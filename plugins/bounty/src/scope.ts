import type { Flawtrail, FlawtrailError, ScopeTarget } from "@flawtrail/plugin-kit";
import { PlatformError } from "../../shared/src/api.ts";
import { line } from "../../shared/src/text.ts";
import { type Rescoped, RESCOPED, type Scoped } from "./kept.ts";
import { type Asset, type Platform, placeOf, PLATFORMS, type Programme, type Scope } from "./platform.ts";

// The scope of a programme goes into the engagements for it, and follows when
// the programme changes it. Whoever tests there hears about that.

/** A little less than an hour, so that every fourth fetch looks, also when it is a moment early. */
const EVERY_MS = 55 * 60_000;
/** Programmes that one run looks at. Each takes up to ten requests, beside those for the reports. The rest follows at once. */
const PROGRAMMES = 6;
/** What an engagement takes from one plugin. */
const TARGETS = 1_000;
/** For the notes of a target: a line or two. */
const NOTE = 300;
/** Of each kind of change, to remember for whoever looks. */
const TOLD = 50;
const NO_LONGER = ["delivered", "closed", "cancelled"];

const keyOf = (p: Programme) => `${p.platform}:${p.id}`;
/** What Flawtrail says when it doesn't take a scope: closed or locked away meanwhile, or not for plugins. */
const refused = (e: unknown) => ["conflict", "forbidden", "not_found"].includes((e as FlawtrailError).code);

/** Brings what is due. `more`: some programmes didn't get their turn. */
export async function followScopes(flawtrail: Flawtrail, platforms: Platform[]): Promise<{ more: boolean; problems: string[] }> {
  const [programmes, off, scoped] = await Promise.all([flawtrail.storage.list<Programme>("programme"), flawtrail.storage.list("noScope"), flawtrail.storage.list<Scoped>("scoped")]);
  const before = new Map(scoped.flatMap((s) => (s.engagement ? [[s.engagement, s.value] as const] : [])));
  const leftAlone = new Set(off.map((o) => o.engagement));
  const connected = programmes.flatMap(({ engagement, value }) => (engagement && value.platform !== "other" && !leftAlone.has(engagement) ? [{ engagement, programme: value }] : []));

  // Nobody follows these any more. Their targets stay, and people can change them from now on.
  const followed = new Set(connected.map((c) => c.engagement));
  for (const engagement of before.keys()) if (!followed.has(engagement)) await letGo(flawtrail, engagement);

  const problems = new Set<string>();
  if (!connected.length || !platforms.length) return { more: false, problems: [] };
  const open = await openOnes(flawtrail);
  const last = (c: (typeof connected)[number]) => {
    const known = before.get(c.engagement);
    return known?.programme === keyOf(c.programme) ? known.at : "";
  };
  const due = [...Map.groupBy(connected.filter((c) => open.has(c.engagement) && platforms.some((p) => p.id === c.programme.platform)), (c) => keyOf(c.programme)).values()]
    .map((all) => ({ programme: all[0]!.programme, engagements: all.map((c) => c.engagement), last: all.map(last).sort()[0]! }))
    .filter((d) => !d.last || Date.now() - Date.parse(d.last) >= EVERY_MS)
    .sort((a, b) => a.last.localeCompare(b.last));

  const silent = new Set<string>();
  let looked = 0;
  for (const { programme, engagements } of due) {
    if (looked === PROGRAMMES) break;
    if (silent.has(programme.platform)) continue;
    looked++;
    let found: Found;
    try {
      found = await look(platforms.find((p) => p.id === programme.platform)!, programme);
    } catch (e) {
      problems.add((e as Error).message);
      silent.add(programme.platform);
      continue;
    }
    for (const engagement of engagements) {
      try {
        await bring(flawtrail, engagement, programme, found, before.get(engagement));
      } catch (e) {
        if (!refused(e)) problems.add((e as Error).message);
        flawtrail.log.warn(`The scope of ${programme.name} wasn't brought in: ${(e as Error).message}`);
      }
    }
  }
  return { more: due.filter((d) => !silent.has(d.programme.platform)).length > looked, problems: [...problems] };
}

/** At once, for whoever waits for it, and says how it went. What doesn't work now, or not for this person, comes with the next fetch. */
export async function bringScope(flawtrail: Flawtrail, platform: Platform, engagement: string, programme: Programme): Promise<string> {
  const later = "Its scope comes in within a minute.";
  if (flawtrail.person?.agent) return later;
  try {
    const found = await look(platform, programme);
    await bring(flawtrail, engagement, programme, found);
    return found.problem || "Its scope is on the Scope page.";
  } catch (e) {
    flawtrail.log.warn(`The scope of ${programme.name} comes later: ${(e as Error).message}`);
    return later;
  }
}

/** The scope, or why there is nothing to bring. */
type Found = { scope: Scope; problem: "" } | { scope: null; problem: string };
/** Fails when the platform doesn't answer. */
async function look(platform: Platform, programme: Programme): Promise<Found> {
  try {
    const scope = await platform.scope(programme);
    // Nobody takes everything away without a word, so an empty one is more likely a mistake of theirs.
    return scope.inside.length || scope.outside.length ? { scope, problem: "" } : { scope: null, problem: `${placeOf(programme)} lists no targets for this programme.` };
  } catch (e) {
    // One that this account can't see any more says nothing about the others.
    if (e instanceof PlatformError && e.status === 404) return { scope: null, problem: e.message };
    throw e;
  }
}

async function openOnes(flawtrail: Flawtrail): Promise<Set<string>> {
  const open = new Set<string>();
  let after: string | undefined;
  do {
    const page = await flawtrail.engagements.list({ limit: 200, after });
    for (const e of page.items) if (!NO_LONGER.includes(e.status)) open.add(e.id);
    after = page.next ?? undefined;
  } while (after);
  return open;
}

/** When nobody wants it any more: at once, or with the next fetch for somebody who may not change the scope. */
export async function stopFollowing(flawtrail: Flawtrail, engagement: string): Promise<void> {
  if (!(await flawtrail.storage.get("scoped", { engagement }))) return;
  if (!(await letGo(flawtrail, engagement))) await flawtrail.schedules.start("fetch");
}

async function letGo(flawtrail: Flawtrail, engagement: string): Promise<boolean> {
  try {
    await flawtrail.engagements.leaveScope(engagement);
  } catch (e) {
    // Closed, for example. The next fetch tries again.
    if (refused(e)) return false;
    throw e;
  }
  const at = { engagement };
  for (const { key } of await flawtrail.storage.list(LISTED, at)) await flawtrail.storage.delete(key, at);
  await Promise.all(["scoped", RESCOPED].map((key) => flawtrail.storage.delete(key, at)));
  return true;
}

async function bring(flawtrail: Flawtrail, engagement: string, programme: Programme, { scope, problem }: Found, before?: Scoped): Promise<void> {
  const at = { engagement };
  const same = before?.programme === keyOf(programme);
  const now = new Date().toISOString();
  if (scope) {
    await flawtrail.engagements.syncScope(engagement, targetsOf(scope, programme));
    const listed = [...sidesOf(scope)];
    const were = await flawtrail.storage.list<string[]>(LISTED, at);
    const known = same ? were.flatMap((w) => w.value) : [];
    const news = known.length ? changes(known, listed) : null;
    if (news) await flawtrail.storage.set(RESCOPED, addTo(await flawtrail.storage.get<Rescoped>(RESCOPED, at), news, now), at);
    else if (!same) await flawtrail.storage.delete(RESCOPED, at);
    if (news || !known.length) {
      for (let i = 0; i * CHUNK < listed.length; i++) await flawtrail.storage.set(`${LISTED}${i}`, listed.slice(i * CHUNK, (i + 1) * CHUNK), at);
      for (const { key } of were) if (Number(key.slice(LISTED.length)) * CHUNK >= listed.length) await flawtrail.storage.delete(key, at);
    }
  }
  await flawtrail.storage.set("scoped", { programme: keyOf(programme), at: now, problem } satisfies Scoped, at);
}

// ── What changed ──

/** With an engagement, as "listed:<n>": what the programme had in its scope the last time, "+" for in and "-" for out. In parts, because one value holds only so much. */
const LISTED = "listed:";
const CHUNK = 40;

const sidesOf = ({ inside, outside }: Scope): Set<string> => new Set([...outside.map((a) => `-${a.name}`), ...inside.map((a) => `+${a.name}`)].filter((s) => s.length > 1));

type Changes = Pick<Rescoped, "out" | "gone" | "fresh">;
/** What nobody may test any more, or may test now. null when that is the same as before. */
function changes(before: string[], now: string[]): Changes | null {
  const [had, has] = [new Set(before), new Set(now)];
  const names = (all: Iterable<string>, side: string, unless: (name: string) => boolean) => [...all].filter((s) => s[0] === side && !unless(s.slice(1))).map((s) => s.slice(1));
  const found = {
    out: names(has, "-", (n) => had.has(`-${n}`)),
    gone: names(had, "+", (n) => has.has(`+${n}`) || has.has(`-${n}`)),
    fresh: names(has, "+", (n) => had.has(`+${n}`) || has.has(`-${n}`)),
  };
  return Object.values(found).some((l) => l.length) ? found : null;
}
/** Together with what nobody has looked at yet. */
function addTo(before: Rescoped | null, news: Changes, at: string): Rescoped {
  const old = before && !before.seen ? before : null;
  const now = new Set(Object.values(news).flat());
  const all = (key: keyof Changes) => [...news[key], ...(old?.[key] ?? []).filter((n) => !now.has(n))];
  const cut = (key: keyof Changes) => all(key).slice(0, TOLD).map((n) => line(n, 200));
  const more = (["out", "gone", "fresh"] as const).reduce((n, key) => n + Math.max(0, all(key).length - TOLD), old?.more ?? 0);
  return { at, out: cut("out"), gone: cut("gone"), fresh: cut("fresh"), more };
}

// ── Their assets as targets ──

/** Their words for kinds of asset, where Flawtrail has a kind of its own. The first that fits. */
const KINDS: [RegExp, ScopeTarget["kind"]][] = [
  [/wildcard/, "domain"],
  [/cidr|ip range/, "ip_range"],
  [/^ip\b|ip address/, "host"],
  [/app(le)? store|testflight|google play|play store|\b(ios|ipa|apk|android|iphone|mobile)\b|windows app/, "mobile_app"],
  [/source code|repositor|github/, "repository"],
  [/\bapi\b/, "api"],
  [/\b(aws|azure|gcp|cloud)\b/, "cloud_account"],
  [/^(url|web ?site|web ?app|domain|host)/, "url"],
];
/** In words for people, where Flawtrail's kind says less, or theirs is hard to read. */
const WORDS: Record<string, string> = {
  "apple store app id": "In the App Store",
  "google play app id": "On Google Play",
  "windows app store app id": "In the Microsoft Store",
  testflight: "On TestFlight",
  "other apk": "Android app (APK)",
  "other ipa": "iOS app (IPA)",
  ios: "iOS app",
  android: "Android app",
  iot: "IoT device",
  other: "",
};
const capital = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);

function targetOf({ name, kind, note, pays }: Asset, inScope: boolean, where: string): ScopeTarget | null {
  const theirs = kind.toLowerCase();
  const found = KINDS.find(([word]) => word.test(theirs))?.[1] ?? "other";
  const address = !/\s/.test(name) && /[.:]/.test(name);
  const ours = found !== "url" ? found : name.includes("*") ? "domain" : /^https?:\/\/|\//i.test(name) ? "url" : address ? "host" : "other";
  const called = found === "mobile_app" || found === "other" ? (WORDS[theirs] ?? capital(theirs)) : "";
  const value = name || called;
  if (!value) return null;
  const said = line(note, 100_000);
  const longer = said.length > NOTE;
  const notes = [called === value ? "" : called, pays, longer ? `${said.slice(0, NOTE).toWellFormed().trimEnd()}… The rest is on ${where}` : said];
  return { kind: ours, value, notes: notes.filter(Boolean).map((n) => (/[.!?]$/.test(n) ? n : `${n}.`)).join(" "), inScope };
}

/** What isn't there would look as if nobody had said anything about it, so the first line says it. */
export function targetsOf({ inside, outside, more }: Scope, programme: Programme): ScopeTarget[] {
  const where = placeOf(programme);
  const made = new Map<string, ScopeTarget>();
  for (const [assets, inScope] of [[outside, false], [inside, true]] as const) {
    for (const asset of [...assets].sort((a, b) => a.name.localeCompare(b.name))) {
      const target = targetOf(asset, inScope, where);
      if (!target) continue;
      const key = `${inScope} ${target.value.toLowerCase()}`;
      const twice = made.get(key);
      // The same app for iOS and for Android, for example.
      if (!twice) made.set(key, target);
      else twice.notes = line([...new Set([twice.notes!, target.notes!].flatMap((n) => n.split(/(?<=\.) /)))].join(" "), 2 * NOTE);
    }
  }
  const all = [...made.values()];
  if (all.length <= TARGETS && !more) return all;
  const shown = all.slice(0, TARGETS - 1);
  const left = all.length - shown.length;
  return [{ kind: "other", value: more ? `More targets on ${where}` : `${left} more ${left === 1 ? "target" : "targets"} on ${where}`, notes: `The programme has more than fit here. Look at its page before you test something that isn’t listed: ${programme.href}`, inScope: true }, ...shown];
}

/** For the panel: whether the scope follows, and as of when. */
export function scopeWords(scoped: Scoped | null, on: boolean, programme: Programme, when: (at: string) => string): { value: string; warning: boolean } {
  if (!on) return { value: "Not kept up to date", warning: false };
  if (!scoped || scoped.programme !== keyOf(programme)) return { value: `Comes from ${PLATFORMS[programme.platform]} with the next fetch`, warning: false };
  if (scoped.problem) return { value: `Not updated. ${scoped.problem}`, warning: true };
  return { value: `Kept up to date from ${PLATFORMS[programme.platform]}, last fetched ${when(scoped.at)}`, warning: false };
}
