import type { Flawtrail, FlawtrailError } from "@flawtrail/plugin-kit";
import { readable } from "../../shared/src/bounty.ts";
import { type Begun, byHandOf, findingsOf, inTurn, isGone, type Report, type Unfiled } from "./kept.ts";
import { type Details, isOpen, isUntold, type Listed, type Platform, type PlatformId, PLATFORMS, type Programme, sameTitle } from "./platform.ts";
import { hackerone } from "./hackerone.ts";
import { bugcrowd } from "./bugcrowd.ts";
import { followScopes } from "./scope.ts";
import { DAY } from "./words.ts";

// Fetches where reports stand. The list of a platform says which reports have
// changed; only those are read in full. What they wrote goes into the
// discussion of the finding. The scope of a programme follows along (scope.ts).

/** The platforms with a token, and what is wrong with the others that somebody began to fill in. */
export async function connect(flawtrail: Flawtrail): Promise<{ platforms: Platform[]; problems: string[] }> {
  const user = String(flawtrail.settings.hackeroneUser ?? "").trim();
  const [one, crowd] = await Promise.all([flawtrail.secrets.has("hackeroneToken"), flawtrail.secrets.has("bugcrowdToken")]);
  return {
    platforms: [...(user && one ? [hackerone(flawtrail)] : []), ...(crowd ? [bugcrowd(flawtrail)] : [])],
    problems: !!user !== one ? [`HackerOne needs both your username and the token. An administrator fills in the ${user ? "token" : "username"} under Settings → Plugins.`] : [],
  };
}
export const platformOf = async (flawtrail: Flawtrail, id: PlatformId): Promise<Platform | null> => (await connect(flawtrail)).platforms.find((p) => p.id === id) ?? null;

/** Stored for nobody in particular: what the last look at the platforms gave. */
export interface Fetched {
  at: string;
  problems: string[];
}
/** Programmes with reports, and no engagement here. Stored for nobody in particular, as "loose". */
export interface Loose {
  programme: Programme;
  reports: number;
}

/** What one run does at most, well inside Flawtrail's own limits. What is left follows in the next run. */
const MOST = { details: 60, calls: 800, kept: 0 };
/** The same for a tool, which gets less. */
export const ONCE = { details: 25, calls: 140, kept: 0 };
/** `kept` counts the reports that were read and kept, so a run knows whether it got anywhere. */
export type Room = typeof MOST;
/** 3,000 reports. */
const PAGES = 30;
/** A text for the discussion. */
const LONGEST = 9_500;
const REST = "\n\nThe rest didn’t fit. Read it there.";

interface Known {
  /** Engagements with a programme, by "hackerone:kelpie-pay". Several can belong to the same one. */
  engagements: Map<string, string[]>;
  /** Findings by "hackerone:2900104". */
  reports: Map<string, { finding: string; report: Report }>;
  /** Findings that were submitted by hand, where nobody knows the number yet. */
  waiting: Map<string, Report>;
  /** The title a finding was submitted with, when that is another one than its own. */
  sent: Map<string, string>;
  /** Engagements where new reports come in automatically. */
  auto: Set<string>;
  /** Engagements where nobody has to accept what was submitted. */
  accept: Set<string>;
  /** "<engagement> <report>" of the ones that were imported before. */
  brought: Set<string>;
}
const keyOf = (platform: string, id: string) => `${platform}:${id}`;
/** With an engagement, as "brought:<report>": it was made a finding of. Whoever deletes that finding doesn't get it again. */
const BROUGHT = "brought:";

async function readKnown(flawtrail: Flawtrail): Promise<Known> {
  const [programmes, reports, sent, auto, accept, brought] = await Promise.all([
    flawtrail.storage.list<Programme>("programme"),
    flawtrail.storage.list<Report>("report"),
    flawtrail.storage.list<string>("sent"),
    flawtrail.storage.list("auto"),
    flawtrail.storage.list("accept"),
    flawtrail.storage.list(BROUGHT),
  ]);
  const known: Known = {
    engagements: new Map(),
    reports: new Map(),
    waiting: new Map(),
    sent: new Map(sent.flatMap((s) => (s.finding ? [[s.finding, s.value]] : []))),
    auto: new Set(auto.flatMap((a) => a.engagement ?? [])),
    accept: new Set(accept.flatMap((a) => a.engagement ?? [])),
    brought: new Set(brought.map((b) => `${b.engagement} ${b.key.slice(BROUGHT.length)}`)),
  };
  for (const { value, engagement } of programmes) if (engagement) known.engagements.set(keyOf(value.platform, value.id), [...(known.engagements.get(keyOf(value.platform, value.id)) ?? []), engagement]);
  for (const { value, finding } of reports) {
    if (!finding) continue;
    if (value.id) known.reports.set(keyOf(value.platform, value.id), { finding, report: value });
    else known.waiting.set(finding, value);
  }
  return known;
}

/** Looks at every platform once. One that doesn't answer mustn't hold up the other. `more`: there is more to read, and it gets somewhere. */
export async function collect(flawtrail: Flawtrail): Promise<{ changed: number; more: boolean; problems: string[]; platforms: number }> {
  const { platforms, problems } = await connect(flawtrail);
  const room = { ...MOST };
  let changed = 0;
  let more = false;
  const loose: Loose[] = [];
  if (platforms.length) {
    const known = await readKnown(flawtrail);
    for (const platform of platforms) {
      try {
        const done = await collectFrom(flawtrail, platform, known, room);
        changed += done.changed;
        more ||= done.more;
        loose.push(...done.loose);
      } catch (e) {
        problems.push((e as Error).message);
        flawtrail.log.error(`${PLATFORMS[platform.id]}: ${(e as Error).message}`);
      }
    }
    if (!problems.length) await flawtrail.storage.set("loose", loose);
  }
  // After the reports, because one of those may just have told which programme an engagement is for.
  const scopes = await followScopes(flawtrail, platforms);
  for (const problem of scopes.problems) if (!problems.includes(problem)) problems.push(problem);
  await flawtrail.storage.set("fetched", { at: new Date().toISOString(), problems } satisfies Fetched);
  return { changed, more: (more && room.kept > 0) || scopes.more, problems, platforms: platforms.length };
}

/** Stored for nobody in particular, as "looked:<platform>": what its list doesn't say about reports that nobody there has decided about. */
interface Looked {
  /** Submitted, which stays so. */
  sent: string[];
  /** Only begun. Looked at again when it changed, or a day later. */
  drafts: { id: string; stamp: string; at: string }[];
}
/** As many as one stored value has room for. */
const LOOKED = 1_000;

/** Everything that was submitted with this account, as the platform's list has it, and apart from it what was only begun there. `more`: some have to be looked at first. */
async function listAll(flawtrail: Flawtrail, platform: Platform, room: Room): Promise<{ reports: Listed[]; drafts: Listed[]; more: boolean }> {
  const all: Listed[] = [];
  for (let page = 1; page <= PAGES; page++) {
    const { reports, more } = await platform.list(page);
    all.push(...reports);
    if (!more) break;
  }
  if (!platform.listsDrafts) return { reports: all, drafts: [], more: false };

  const key = `looked:${platform.id}`;
  const before = await flawtrail.storage.get<Looked>(key);
  const sent = new Set(before?.sent);
  const begun = new Map(before?.drafts.map((d) => [d.id, d]));
  const now: Looked = { sent: [], drafts: [] };
  const reports: Listed[] = [];
  const drafts: Listed[] = [];
  let more = false;
  for (const r of all) {
    if (r.stand !== "new") {
      reports.push(r);
      continue;
    }
    let draft = begun.get(r.id);
    if (!sent.has(r.id) && !(draft?.stamp === r.stamp && Date.now() - Date.parse(draft.at) < DAY)) {
      if (room.details <= 0) {
        more = true;
        continue;
      }
      room.details--;
      room.kept++;
      draft = (await platform.get(r.id))?.draft ? { id: r.id, stamp: r.stamp, at: new Date().toISOString() } : undefined;
    }
    if (draft) now.drafts.push(draft);
    else now.sent.push(r.id);
    (draft ? drafts : reports).push(r);
  }
  await flawtrail.storage.set(key, { sent: now.sent.slice(0, LOOKED), drafts: now.drafts.slice(0, LOOKED / 10) } satisfies Looked);
  return { reports, drafts, more };
}

/** A finding whose report is only a draft there isn't submitted. Once the draft is, the finding gets its report. */
async function followDrafts(flawtrail: Flawtrail, platform: Platform, known: Known, { reports, drafts, more }: Awaited<ReturnType<typeof listAll>>): Promise<void> {
  for (const { id, href } of drafts) {
    const mine = known.reports.get(keyOf(platform.id, id));
    if (!mine) continue;
    const at = { finding: mine.finding };
    const { engagement } = await flawtrail.findings.get(mine.finding);
    await flawtrail.storage.set("draft", { platform: platform.id, id, href } satisfies Begun, at);
    await flawtrail.storage.delete("report", at);
    await flawtrail.storage.delete(BROUGHT + id, { engagement: engagement.id });
    known.reports.delete(keyOf(platform.id, id));
  }
  for (const { finding, value } of await flawtrail.storage.list<Begun>("draft")) {
    if (!finding || value.platform !== platform.id || drafts.some((d) => d.id === value.id)) continue;
    const sent = reports.some((r) => r.id === value.id);
    // Not looked at yet.
    if (!sent && more) continue;
    await flawtrail.storage.delete("draft", { finding });
    const key = keyOf(platform.id, value.id);
    // It may have got another report by now.
    if (!sent || known.reports.has(key) || [...known.reports.values()].some((r) => r.finding === finding) || isGone(await flawtrail.findings.get(finding))) continue;
    const report: Report = { ...(known.waiting.get(finding) ?? blank(platform.id)), id: value.id };
    await flawtrail.storage.set("report", report, { finding });
    known.reports.set(key, { finding, report });
    known.waiting.delete(finding);
  }
}
const unfiledOf = (programme: Programme, reports: Listed[]): Unfiled => ({ programme, reports: reports.map(({ id, title, word, stand, rating, href, stamp }) => ({ id, title, word, stand, rating, href, stamp })).slice(0, 200) });

/** The reports of one programme that no finding here belongs to. */
export async function lookFor(flawtrail: Flawtrail, platform: Platform, programme: Programme): Promise<Unfiled> {
  const [all, { reports }] = await Promise.all([listAll(flawtrail, platform, { ...ONCE }), readKnown(flawtrail)]);
  return unfiledOf(programme, all.reports.filter((r) => r.programme.id === programme.id && !reports.has(keyOf(platform.id, r.id))));
}

/** Somebody waits for the window, so this looks no longer than that. */
const LOOK_MS = 8_000;
/**
 * A report that was submitted to this programme with this account, has one of
 * these titles and belongs to no finding here: somebody wrote it on the platform
 * itself. The last fetch may know it already, or else the platform is asked.
 * `asked`: it answered. Of a long list it may have shown only the first pages
 * in that time, and for the rest there is what the last fetch found.
 */
export async function findThere(flawtrail: Flawtrail, programme: Programme, titles: string[]): Promise<{ id: string; asked: boolean }> {
  const [reports, unfiled] = await Promise.all([flawtrail.storage.list<Report>("report"), flawtrail.storage.list<Unfiled>("unfiled")]);
  const known = new Set(reports.map((r) => keyOf(r.value.platform, r.value.id)));
  const wanted = titles.map(sameTitle);
  const idIn = (all: Pick<Listed, "id" | "title">[]) => all.find((r) => !known.has(keyOf(programme.platform, r.id)) && wanted.includes(sameTitle(r.title)))?.id ?? "";
  let id = idIn(unfiled.flatMap(({ value }) => (keyOf(value.programme.platform, value.programme.id) === keyOf(programme.platform, programme.id) ? value.reports : [])));
  let asked = !!id;
  const until = Date.now() + LOOK_MS;
  const left = () => Math.ceil((until - Date.now()) / 1000);
  try {
    const platform = await platformOf({ ...flawtrail, fetch: (url, o) => flawtrail.fetch(url, { ...o, timeout: Math.max(1, left()) }) }, programme.platform);
    for (let page = 1, more = !!platform; !id && more && page <= PAGES && left() > 0; page++) {
      const listed = await platform!.list(page);
      asked = true;
      id = idIn(listed.reports.filter((r) => r.programme.id === programme.id));
      more = listed.more;
    }
  } catch (e) {
    flawtrail.log.warn(`Couldn't look for a report with the same title: ${(e as Error).message}`);
  }
  return { id, asked };
}

async function collectFrom(flawtrail: Flawtrail, platform: Platform, known: Known, room: Room) {
  const started = new Date().toISOString();
  const listed = await listAll(flawtrail, platform, room);
  const all = listed.reports;
  await followDrafts(flawtrail, platform, known, listed);
  const byProgramme = new Map<string, Listed[]>();
  for (const r of all) if (!known.reports.has(keyOf(platform.id, r.id)) && r.programme.id) byProgramme.set(r.programme.id, [...(byProgramme.get(r.programme.id) ?? []), r]);
  await adopt(flawtrail, platform, known, new Map(all.map((r) => [r.programme.id, r.programme.name])));

  const loose: Loose[] = [];
  const unfiled = new Map<string, Unfiled>();
  for (const [id, reports] of byProgramme) {
    const engagements = known.engagements.get(keyOf(platform.id, id)) ?? [];
    if (!engagements.length) {
      loose.push({ programme: { platform: platform.id, id, name: reports[0]!.programme.name || id, href: "" }, reports: reports.length });
      continue;
    }
    const left = await linkByTitle(flawtrail, platform, known, engagements, reports);
    // One where they come in automatically gets what has no finding yet, or else the newest of the programme.
    if (left.length) unfiled.set(engagements.find((e) => known.auto.has(e)) ?? engagements[0]!, unfiledOf({ platform: platform.id, id, name: reports[0]!.programme.name || id, href: "" }, left));
  }
  let { more } = listed;
  for (const [engagement, u] of unfiled) {
    const fresh = known.auto.has(engagement) ? u.reports.filter((r) => !known.brought.has(`${engagement} ${r.id}`)) : [];
    if (!fresh.length) continue;
    try {
      const { left } = await bringIn(flawtrail, platform, engagement, fresh, room);
      more ||= !!left.length;
      u.reports = u.reports.filter((r) => left.includes(r) || !fresh.includes(r));
    } catch (e) {
      // An engagement that is closed takes nothing new. They stay on its list, where people see them.
      if (!["conflict", "forbidden", "not_found"].includes((e as FlawtrailError).code)) throw e;
      flawtrail.log.warn(`New reports of ${u.programme.name} wait: ${(e as Error).message}`);
    }
  }
  for (const [key, engagements] of known.engagements) if (key.startsWith(`${platform.id}:`)) for (const engagement of engagements) await putUnfiled(flawtrail, engagement, unfiled.get(engagement));
  // Everything that arrived is on the list by now, so what isn't there never did.
  for (const { finding, value } of await flawtrail.storage.list<{ at: string; platform: PlatformId }>("unsure")) if (finding && value.platform === platform.id && value.at < started) await flawtrail.storage.delete("unsure", { finding });

  let changed = 0;
  for (const r of all) {
    const mine = known.reports.get(keyOf(platform.id, r.id));
    if (!mine || mine.report.stamp === r.stamp) continue;
    if (room.details <= 0 || room.calls <= 0) {
      more = true;
      break;
    }
    if (await refresh(flawtrail, platform, mine, r, room)) changed++;
  }
  for (const [key, engagements] of known.engagements) if (key.startsWith(`${platform.id}:`)) for (const engagement of engagements) if (known.accept.has(engagement)) await acceptHandedIn(flawtrail, engagement);
  return { changed, more, loose };
}

/** At a time. */
const ACCEPTED = 100;
/** Takes findings out of triage that the platform has a report for: there is nothing left to decide about them. The oldest report gets the first number. */
export async function acceptHandedIn(flawtrail: Flawtrail, engagement: string): Promise<number> {
  const waiting = (await findingsOf(flawtrail, engagement)).filter((f) => f.state === "triage");
  if (!waiting.length) return 0;
  const handedIn = new Map((await flawtrail.storage.list<Report>("report")).flatMap((r) => (r.value.id ? [[r.finding, r.value.handedIn.at]] : [])));
  const ids = waiting.filter((f) => handedIn.has(f.id)).sort((a, b) => handedIn.get(a.id)!.localeCompare(handedIn.get(b.id)!)).map((f) => f.id);
  let accepted = 0;
  try {
    for (let i = 0; i < ids.length; i += ACCEPTED) accepted += (await flawtrail.triage.accept(ids.slice(i, i + ACCEPTED))).accepted;
  } catch (e) {
    // Closed meanwhile. They wait until somebody opens it again.
    if ((e as FlawtrailError).code !== "conflict") throw e;
  }
  return accepted;
}

async function putUnfiled(flawtrail: Flawtrail, engagement: string, value: Unfiled | undefined) {
  if (value?.reports.length) await flawtrail.storage.set("unfiled", value, { engagement });
  else await flawtrail.storage.delete("unfiled", { engagement });
}

/** Makes a finding in triage out of each of these, as far as there is room, and gives back the rest. */
export async function bringIn(flawtrail: Flawtrail, platform: Platform, engagement: string, reports: Unfiled["reports"], room: Room): Promise<{ added: number; left: Unfiled["reports"] }> {
  let added = 0;
  const left = [...reports];
  while (left.length && room.details > 0 && room.calls > 0) {
    const r = left.shift()!;
    const found = await platform.get(r.id);
    if (!found || found.draft) {
      room.details--;
      continue;
    }
    const { description, impact, severity, cwe, cvss, affected } = found.text;
    const { findings } = await flawtrail.triage.add(
      engagement,
      [{ rule: r.id, title: r.title, severity: severity ?? r.rating?.severity ?? "info", cvss: cvss || undefined, cwe: cwe || undefined, affected, description: readable(description), impact: readable(impact), references: [r.href] }],
      { source: PLATFORMS[platform.id] },
    );
    room.calls -= 2;
    if (!findings[0]) continue;
    await flawtrail.storage.set(BROUGHT + r.id, true, { engagement });
    await refresh(flawtrail, platform, { finding: findings[0], report: { ...blank(platform.id), id: r.id } }, r, room, found);
    added++;
  }
  return { added, left };
}

/** An engagement for bug bounty belongs to the programme that it or its customer is called like. */
async function adopt(flawtrail: Flawtrail, platform: Platform, known: Known, names: Map<string, string>) {
  names.delete("");
  if (!names.size) return;
  const apart = await flawtrail.storage.list("apart");
  const taken = new Set([...[...known.engagements.values()].flat(), ...apart.map((a) => a.engagement)]);
  let after: string | undefined;
  do {
    const page = await flawtrail.engagements.list({ limit: 200, after });
    for (const e of page.items) {
      if (e.type !== "bug_bounty" || taken.has(e.id)) continue;
      const called = [e.title, e.customer ?? ""].map(sameTitle).filter(Boolean);
      const found = [...names].find((programme) => programme.some((name) => called.includes(sameTitle(name))));
      const programme = found && (await platform.programme(found[0]));
      if (!programme) continue;
      await flawtrail.storage.set("programme", programme, { engagement: e.id });
      const key = keyOf(platform.id, programme.id);
      known.engagements.set(key, [...(known.engagements.get(key) ?? []), e.id]);
    }
    after = page.next ?? undefined;
  } while (after);
}

/** Reports that were submitted before Flawtrail knew about them. The same title in the same programme is the same report. */
async function linkByTitle(flawtrail: Flawtrail, platform: Platform, known: Known, engagements: string[], reports: Listed[]): Promise<Listed[]> {
  const taken = new Set([...known.reports.values()].map((r) => r.finding));
  const findings = (await inTurn(engagements, (e) => findingsOf(flawtrail, e))).flat().filter((f) => !taken.has(f.id));
  const left: Listed[] = [];
  for (const r of reports) {
    const at = findings.findIndex((f) => [f.title, known.sent.get(f.id) ?? ""].some((t) => sameTitle(t) === sameTitle(r.title)));
    if (at < 0) {
      left.push(r);
      continue;
    }
    const [f] = findings.splice(at, 1);
    const report = known.waiting.get(f!.id) ?? blank(platform.id);
    known.reports.set(keyOf(platform.id, r.id), { finding: f!.id, report: { ...report, id: r.id } });
  }
  return left;
}

/** What they last wrote. What somebody pasted stands for everything up to when they did. */
export const theirsOf = (told: Report["theirs"], pasted: Report["pasted"]): Report["theirs"] => {
  if (!pasted || (told && told.at > (isUntold(told.text) ? pasted.until : pasted.at))) return told;
  const { at, from, text } = pasted;
  return { at, from, text };
};

export const blank = (platform: PlatformId): Report => ({ platform, id: "", href: "", handedIn: { at: "", by: "" }, word: "New", stand: "new", rating: null, paid: [], closed: "", theirs: null, ours: "", since: "", stamp: "", synced: "" });

/** Reads one report in full, unless it was read just now, and keeps what is new about it. Says whether it is another one than before. */
export async function refresh(flawtrail: Flawtrail, platform: Platform, { finding, report }: { finding: string; report: Report }, listed: Pick<Listed, "id" | "rating" | "stamp"> | null, room: Room, read?: Details): Promise<boolean> {
  room.details--;
  const found = read ?? (await platform.get(report.id || listed!.id));
  if (!found) return false;
  const { synced, all } = await bringMessages(flawtrail, finding, platform.id, found, report.synced, room);
  const told = found.messages.filter((m) => !m.ours && m.personal).at(-1);
  // What somebody here said counts until the platform says something new.
  const said = byHandOf(report);
  const byHand = said?.over === found.word ? said : undefined;
  const { word, stand } = byHand ?? found;
  const { duplicate: _, ...before } = report;
  const now: Report = {
    ...before,
    since: report.since || report.handedIn.at || new Date().toISOString(),
    id: found.id,
    href: found.href,
    handedIn: { at: report.handedIn.at || found.sent, by: report.handedIn.by },
    word,
    stand,
    byHand,
    rating: found.rating ?? listed?.rating ?? report.rating,
    // A platform that doesn't tell leaves what people filled in.
    paid: found.paid.length ? found.paid : report.paid,
    closed: isOpen(stand) ? "" : report.closed || found.closed || new Date().toISOString(),
    theirs: theirsOf(told ? { at: told.at, from: told.from, text: told.text.slice(0, 1_000).toWellFormed() } : null, report.pasted),
    ours: found.messages.filter((m) => m.ours).at(-1)?.at ?? report.ours,
    // Without it the next run comes back for the rest.
    stamp: all ? (listed?.stamp ?? report.stamp) : "",
    synced,
  };
  await flawtrail.storage.set("report", now, { finding });
  room.calls -= 3;
  room.kept++;
  return now.word !== report.word || now.stand !== report.stand || now.theirs?.at !== report.theirs?.at || now.paid.length !== report.paid.length;
}

/** What was said on the platform, for the discussion of the finding. Each message once, and changed when it changed there. */
async function bringMessages(flawtrail: Flawtrail, finding: string, platform: PlatformId, { id, messages }: Details, from: string, room: Room): Promise<{ synced: string; all: boolean }> {
  let synced = from;
  if (flawtrail.settings.comments === false) return { synced, all: true };
  for (const m of messages.filter((x) => x.text && x.changed >= from).sort((a, b) => a.changed.localeCompare(b.changed))) {
    if (room.calls <= 0) return { synced, all: false };
    const text = readable(m.text);
    await flawtrail.comments.add(finding, text.length > LONGEST ? text.slice(0, LONGEST).toWellFormed() + REST : text, { visibility: "internal", thread: keyOf(platform, id), key: m.key, from: `${m.from}, on ${PLATFORMS[platform]}`.slice(0, 100), at: m.at });
    room.calls--;
    synced = m.changed;
  }
  return { synced, all: true };
}
