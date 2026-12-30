import { definePlugin, type FetchOptions, type Flawtrail, type InventoryAsset, type InventoryReported } from "@flawtrail/plugin-kit";
import { ASK, PlatformError } from "./api.ts";
import { howItRuns, num, plural, resting, type Overview } from "./overview.ts";
import { line } from "./text.ts";

// What Censys, Shodan and ipapi have in common: they are asked about one address at a time, that costs something or has a
// limit, and it tells them what a customer has. So nothing is looked up before somebody has seen how many addresses it is
// and started it, never more than so many a day, and not again before an answer is old. A service brings its own API.

export interface Service {
  /** "Censys" */
  name: string;
  /** What a lookup is paid with there: "credit". Left out when nothing runs out but the number for a day. */
  paidIn?: string;
  /** At most so many lookups a day. */
  perDay: number;
  /** For so many days an answer isn't asked for again. */
  freshDays: number;
  /** Between two lookups, in milliseconds. */
  pause: number;
  /** What it says about an address, or null when it has nothing about it. */
  look(address: string): Promise<InventoryAsset | null>;
}

/** Where a sync is. All of it is in one value, so a turn that was cut off goes on from there. */
interface Sync {
  /** Somebody has seen what it costs and started it. */
  on: boolean;
  /** Said once, beside the source, that it waits for that. */
  told?: boolean;
  /** Under way since. All times are in milliseconds. */
  began?: number;
  ended?: number;
  /** Not before then: it went wrong, or the day's lookups are used up. */
  rest?: number;
  problem?: string;
  /** Of the sync that is under way, or of the last one. */
  looked: number;
  unknown: number;
  news: number;
  waiting: number;
  /** Addresses that it couldn't answer for. Not again in this sync, or it would never end. */
  skipped: string[];
}
const FIRST: Sync = { on: false, looked: 0, unknown: 0, news: 0, waiting: 0, skipped: [] };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A turn has two minutes at the most, and what was found has to go in too. The next turn goes on. */
const TURN = 70_000;
/** Lookups in a turn: a run can send 200 requests, and one can take two. */
const AT_ONCE = 90;
/** Characters of answers that wait before they go in. */
const WAITING = 3_000_000;
const AFTER_TROUBLE = 60 * MINUTE;
const TOO_MANY_SKIPPED = 20;

const sync = async (flawtrail: Flawtrail): Promise<Sync> => ({ ...FIRST, ...(await flawtrail.storage.get<Sync>("sync")) });
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
const tomorrow = (at: number) => Date.parse(dayOf(at)) + DAY;

/** The service said no, and it would say the same about the next address. */
export class Stop extends PlatformError {}

// ── How many today ──

// Somebody can press the button while a sync is under way, so each has a number of its own and none is lost.
const today = () => `day:${dayOf(Date.now())}:`;
const usedToday = async (flawtrail: Flawtrail, but = ""): Promise<number> => (await flawtrail.storage.list<number>(today(), "shared")).reduce((n, d) => (d.key === but ? n : n + d.value), 0);
const KEPT = { ttl: (2 * DAY) / 1000 };

// ── What was looked up, and when ──

// Asset → when, in seconds. In 256 parts, because a stored value has room for 64 kB.
type Marks = Record<string, number>;
const partOf = (id: string) => `looked:${[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 256, 7).toString(16).padStart(2, "0")}`;
async function lookedUp(flawtrail: Flawtrail): Promise<Marks> {
  return Object.assign({}, ...(await flawtrail.storage.list<Marks>("looked:", "shared")).map((p) => p.value)) as Marks;
}
async function mark(flawtrail: Flawtrail, ids: string[], at: number): Promise<void> {
  for (const [part, own] of Map.groupBy(ids, partOf)) {
    const before = (await flawtrail.storage.get<Marks>(part)) ?? {};
    // Assets that are long gone don't stay in here for ever.
    const kept = Object.entries(before).filter(([, when]) => when * 1000 > at - 400 * DAY);
    await flawtrail.storage.set(part, { ...Object.fromEntries(kept), ...Object.fromEntries(own.map((id) => [id, Math.floor(at / 1000)])) });
  }
}

interface Address {
  value: string;
  /** Two customers can have the same one. It is looked up once. */
  at: { id: string; customer: string }[];
  /** 0: never. */
  looked: number;
}
/** Every address that it may look up, those that it never looked up first and then the oldest answers. */
async function addresses(flawtrail: Flawtrail, pages: number): Promise<{ all: Address[]; more: boolean }> {
  const marks = await lookedUp(flawtrail);
  const by = new Map<string, Address>();
  let after: string | null = null;
  for (let page = 0; page < pages; page++) {
    const { items, next }: Awaited<ReturnType<Flawtrail["inventory"]["targets"]>> = await flawtrail.inventory.targets({ types: ["ip"], ...(after && { after }), limit: 1000 });
    for (const { id, value, customer } of items) {
      const looked = (marks[id] ?? 0) * 1000;
      const known = by.get(value);
      // One that only just came in for another customer has to be looked up for them too.
      by.set(value, { value, at: [...(known?.at ?? []), { id, customer }], looked: known ? Math.min(known.looked, looked) : looked });
    }
    if (!(after = next)) break;
  }
  return { all: [...by.values()].sort((a, b) => a.looked - b.looked), more: !!after };
}
const isDue = (a: Address, s: Service) => a.looked < Date.now() - s.freshDays * DAY;

// ── Looking up ──

const total = (r: InventoryReported) => r.created + r.enriched;

/** One turn. It does what fits, and says whether the next one has something left to do. */
async function turn(s: Service, flawtrail: Flawtrail): Promise<void> {
  const source = await flawtrail.inventory.source();
  let now = await sync(flawtrail);
  if (source.state !== "active" || !source.customers.length) return;
  if (!now.on) {
    if (!source.everyMinutes || now.told) return;
    await flawtrail.storage.set("sync", { ...now, told: true });
    throw new Error(`Nothing is looked up yet. See how many lookups it will be and start the first sync under Settings → Plugins → ${s.name} → Lookups.`);
  }
  if (resting(source, now)) return;
  if (!now.began) {
    if (!source.everyMinutes || Date.now() < (now.ended ?? 0) + source.everyMinutes * MINUTE) return;
    now = { ...FIRST, on: true, began: Date.now(), ended: now.ended };
  }

  const key = `${today()}sync`;
  const before = (await flawtrail.storage.get<number>(key)) ?? 0;
  const left = s.perDay - (await usedToday(flawtrail));
  const due = (await addresses(flawtrail, 100)).all.filter((a) => isDue(a, s) && !now.skipped.includes(a.value));
  if (due.length && left <= 0) return flawtrail.storage.set("sync", { ...now, rest: tomorrow(Date.now()) });
  const some = due.slice(0, Math.min(left, AT_ONCE));
  // All of them count already: if this turn is cut off, there were too few today and never too many.
  if (some.length) await flawtrail.storage.set(key, before + some.length, KEPT);

  const until = Date.now() + TURN;
  const found = new Map<string, InventoryAsset[]>();
  let ids: string[] = [];
  let size = 0;
  let asked = 0;
  let trouble: unknown;
  async function bringIn() {
    for (const [customer, assets] of found) {
      const r = await flawtrail.inventory.report({ customer, run: `sync ${now.began} ${asked}`, assets });
      now.news += total(r);
      now.waiting += r.review;
    }
    await mark(flawtrail, ids, Date.now());
    found.clear();
    ids = [];
    size = 0;
  }
  try {
    for (const a of some) {
      if (Date.now() > until) break;
      if (asked) await flawtrail.sleep(s.pause);
      try {
        const asset = await s.look(a.value);
        asked++;
        now.looked++;
        if (!asset) now.unknown++;
        for (const { id, customer } of a.at) {
          ids.push(id);
          if (asset) found.set(customer, [...(found.get(customer) ?? []), asset]);
        }
        size += asset ? JSON.stringify(asset).length * a.at.length : 0;
      } catch (e) {
        // An answer that never came can have been counted there.
        asked++;
        now.skipped.push(a.value);
        if (e instanceof Stop || now.skipped.length >= TOO_MANY_SKIPPED) throw e;
        flawtrail.log.warn(`No answer about one address: ${(e as Error).message}`);
      }
      if (size > WAITING) await bringIn();
    }
  } catch (e) {
    trouble = e;
  }
  try {
    await bringIn();
  } catch (e) {
    trouble ??= e;
  }

  await flawtrail.storage.set(key, before + asked, KEPT);
  const remaining = due.length - asked;
  // Somebody may have stopped it in the meantime.
  if (!(await sync(flawtrail)).on) return flawtrail.storage.set("sync", { ...now, on: false, began: undefined, ended: Date.now() });
  if (trouble) {
    await flawtrail.storage.set("sync", { ...now, skipped: [], rest: Date.now() + AFTER_TROUBLE, problem: (trouble as Error).message });
    throw trouble;
  }
  if (remaining > 0) {
    await flawtrail.storage.set("sync", { ...now, rest: left - asked > 0 ? undefined : tomorrow(Date.now()), problem: undefined });
    if (left - asked > 0) await flawtrail.schedules.start("sync");
    return;
  }
  const { length } = now.skipped;
  await flawtrail.storage.set("sync", { ...now, began: undefined, rest: undefined, ended: Date.now(), problem: length ? `${s.name} gave no answer about ${plural(length, "address", "addresses")}. The next sync asks again.` : undefined });
}

// ── What people see ──

/** What stands before anything is looked up: how many, what it costs and how long it takes. */
function costs(s: Service, due: number, left: number): string {
  const n = plural(due, "address", "addresses");
  const paid = s.paidIn ? ` and uses ${due === 1 ? `one of your ${s.name} ${s.paidIn}s` : `${num(due)} of your ${s.name} ${s.paidIn}s`}` : "";
  const days = due <= left ? 0 : Math.ceil((due - left) / s.perDay);
  return `A sync now looks up ${n}${paid}.${days ? ` With at most ${num(s.perDay)} a day it is done in ${plural(days + 1, "day")}.` : ""}`;
}

/** Nothing here is about one address, so anybody who manages plugins may read it. */
async function overview(s: Service, flawtrail: Flawtrail): Promise<Overview> {
  const [source, now, used, { all, more }] = [await flawtrail.inventory.source(), await sync(flawtrail), await usedToday(flawtrail), await addresses(flawtrail, 20)];
  const due = all.filter((a) => isDue(a, s));
  const each = (list: Address[]) => {
    const by = new Map<string, number>();
    for (const a of list) for (const customer of new Set(a.at.map((x) => x.customer))) by.set(customer, (by.get(customer) ?? 0) + 1);
    return by;
  };
  const [allOf, dueOf] = [each(all), each(due)];
  const left = Math.max(0, s.perDay - used);
  const running = !!now.began && now.on;
  const again = running ? resting(source, now) : 0;
  const notes: string[] = [];
  if (source.hidden) notes.push(`${plural(source.hidden, "customer")} whose inventory you can't open ${source.hidden === 1 ? "isn't" : "aren't"} counted here. A sync looks up their addresses too.`);
  if (more) notes.push(`Only the first ${num(all.length)} addresses are counted here.`);
  const results = [plural(now.looked, "address", "addresses") + " looked up", now.unknown && `${num(now.unknown)} unknown to ${s.name}`, now.news && `${num(now.news)} with something new`, now.waiting && `${num(now.waiting)} waiting for review`].filter(Boolean).join(", ");
  return {
    status: running ? (again ? "waiting" : "running") : now.ended ? "done" : "never",
    results: running || now.ended ? results : "",
    ended: now.ended ? new Date(now.ended).toISOString() : null,
    again: again ? new Date(again).toISOString() : null,
    problem: now.problem ?? "",
    notes,
    numbers: [
      { label: "Addresses it may look up", value: num(all.length) },
      { label: `Not looked up in ${plural(s.freshDays, "day")}`, value: num(due.length) },
      { label: "Lookups today", value: `${num(used)} of ${num(s.perDay)}` },
    ],
    table: {
      columns: ["Customer", "Addresses", "To look up"],
      rows: source.customers.map((c) => [c.name, num(allOf.get(c.id) ?? 0), num(dueOf.get(c.id) ?? 0)]),
    },
    ...howItRuns(source, now.on),
    next: due.length ? costs(s, due.length, left) : all.length ? "Every address was looked up lately. There is nothing to do." : "",
    start: source.state !== "active" || !(all.length + source.hidden) ? "" : !running ? (now.ended ? "Sync now" : "Start the first sync") : again && now.problem ? "Try again now" : "",
    stop: running ? "Stop" : "",
  };
}

/** The parts of a plugin that looks addresses up. */
export function lookups(service: (flawtrail: Flawtrail) => Service | Promise<Service>) {
  return definePlugin({
    schedules: { sync: async (_, flawtrail) => turn(await service(flawtrail), flawtrail) },

    actions: {
      async lookUp({ assetId }, flawtrail) {
        const s = await service(flawtrail);
        const [target] = (await flawtrail.inventory.targets({ asset: assetId!, types: ["ip"] })).items;
        if (!target) throw new Error(`${s.name} isn't asked about this one. An administrator chooses the customers, and only public addresses are looked up.`);
        if ((await usedToday(flawtrail)) >= s.perDay) throw new Error(`Today's lookups are used up: ${num(s.perDay)} at most. An administrator can allow more in the plugin's settings.`);
        const asset = await s.look(target.value);
        await flawtrail.storage.set(`${today()}${target.id}:${Date.now()}`, 1, KEPT);
        await mark(flawtrail, [target.id], Date.now());
        if (!asset) return { message: `${s.name} has nothing about ${target.value}.` };
        const r = await flawtrail.inventory.report({ customer: target.customer, run: `asset ${target.id} ${Date.now()}`, assets: [asset] });
        if (r.review) return { message: `Something new about ${target.value} from ${s.name} waits for review.` };
        return { message: total(r) ? `Updated ${target.value} with what ${s.name} has.` : `${s.name} says nothing new about ${target.value}.` };
      },
    },

    calls: {
      overview: async (_, flawtrail) => overview(await service(flawtrail), flawtrail),
      async start(_, flawtrail) {
        const { ended } = await sync(flawtrail);
        await flawtrail.storage.set("sync", { ...FIRST, on: true, began: Date.now(), ended } satisfies Sync);
        await flawtrail.schedules.start("sync");
      },
      async stop(_, flawtrail) {
        const now = await sync(flawtrail);
        await flawtrail.storage.set("sync", { ...now, on: false, told: true, began: undefined, rest: undefined, ended: Date.now() } satisfies Sync);
      },
    },
  });
}

// ── Asking ──

const reasons = (name: string): Record<number, string> => ({
  401: `${name} doesn't accept the API key. ${ASK}`,
  402: `${name} says there is nothing left to pay for lookups with.`,
  403: `${name} doesn't let this key look addresses up. Its plan or its role may not include it. ${ASK}`,
  429: `${name} is getting too many requests, or the number that comes with the plan is used up. It is tried again later.`,
});
const TWICE = new Set([429, 502, 503, 504]);

/** What a service answers about an address. null: it has nothing about it (404). */
export async function ask<T extends object>(flawtrail: Flawtrail, name: string, url: string, o: Pick<FetchOptions, "auth" | "headers"> & { words: (answer: T) => unknown; reason?: (status: number, answer: T) => string | undefined }): Promise<T | null> {
  const get = () => flawtrail.fetch(url, { auth: o.auth, headers: { accept: "application/json", ...o.headers }, timeout: 20 });
  let r = await get();
  if (TWICE.has(r.status)) {
    await flawtrail.sleep(2500);
    r = await get();
  }
  let json: unknown = null;
  try {
    json = r.json();
  } catch {
    // Said below.
  }
  const answer = (json && typeof json === "object" ? json : {}) as T;
  if (r.status === 404) return null;
  if (r.ok && json && typeof json === "object") return answer;
  if (r.ok) throw new PlatformError(`${name} gave an answer that Flawtrail can't read.`, r.status);
  const said = line(o.words(answer) ?? "", 200);
  const text = [o.reason?.(r.status, answer) ?? reasons(name)[r.status] ?? `${name} answered with status ${r.status}.`, said && `${name} says: ${said}`].filter(Boolean).join(" ");
  throw r.status in reasons(name) ? new Stop(text, r.status) : new PlatformError(text, r.status);
}
