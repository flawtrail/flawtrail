import { definePlugin, type Flawtrail, type InventoryAsset, type InventorySource } from "@flawtrail/plugin-kit";
import { howItRuns, num, plural, resting, type Overview } from "../../shared/src/overview.ts";
import { PAGE, companyOf, readItem, readSettings, serviceNow, type Row, type Settings } from "./cmdb.ts";

// Reads configuration items into the asset inventory: whose they are, who looks after them, and whether they are still in
// use. It takes what changed since the last time, and all of them once a week, so that what ServiceNow still says doesn't
// look old. Where each field goes is chosen under Sources in the inventory; who and what it is here, Flawtrail finds out.

/** Where a sync is. All of it is in one value, so a turn that was cut off goes on from there. */
interface Sync {
  /** Somebody has seen how much it is and started it. */
  on: boolean;
  /** Said once, beside the source, that it waits for that. */
  told?: boolean;
  /** Under way since. All times are in milliseconds. */
  began?: number;
  ended?: number;
  rest?: number;
  problem?: string;
  /** Only what changed since then; empty for all of them. As ServiceNow writes a time. */
  since: string;
  /** What it goes by. With other settings, all of them have to be read again. */
  by?: string;
  /** How far it is: which class, and after which sys_id. */
  at: number;
  after: string;
  read: number;
  news: number;
  waiting: number;
  refused: number;
  /** Items of a company that isn't in the settings, and some of the names. */
  strangers: number;
  companies: string[];
  /** The last time that it got to the end, and the last time with all of them: when those began. */
  good?: number;
  all?: number;
}
const FIRST = { on: false, since: "", at: 0, after: "", read: 0, news: 0, waiting: 0, refused: 0, strangers: 0, companies: [] as string[] } satisfies Sync;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TURN = 70_000;
const PAGES = 40;
const AFTER_TROUBLE = 60 * MINUTE;
const ALL_AGAIN = 7 * DAY;

const sync = async (flawtrail: Flawtrail): Promise<Sync> => ({ ...FIRST, ...(await flawtrail.storage.get<Sync>("sync")) });
/** A day more than it has to be: an instance can read the time in its own zone. */
const from = (at: number) => new Date(at - DAY).toISOString().slice(0, 19).replace("T", " ");
const signature = (source: InventorySource, o: Settings, site: unknown) => JSON.stringify([site, o.classes, o.filter, o.company, [...o.customers], o.retired, [...source.fields].sort(), source.customers.map((c) => c.id).sort()]);

/** Whose an item is. Undefined: nobody's that is known here. */
function whose(source: InventorySource, o: Settings) {
  const by = new Map(source.customers.map((c) => [c.name.trim().toLowerCase(), c.id]));
  return (r: Row): string | undefined => {
    if (!o.customers.size) return source.customers[0]?.id;
    const here = companyOf(r, o).flatMap((c) => o.customers.get(c.toLowerCase()) ?? [])[0];
    return here && by.get(here.trim().toLowerCase());
  };
}
/** Guessing whose something is would show it to somebody else. */
const mustSay = (source: InventorySource, o: Settings) => (!o.customers.size && source.customers.length + source.hidden > 1 ? "Several customers were chosen for this source. Say in the plugin's settings which company in ServiceNow is which of them." : "");

async function turn(flawtrail: Flawtrail): Promise<void> {
  const source = await flawtrail.inventory.source();
  let now = await sync(flawtrail);
  if (source.state !== "active" || !source.customers.length) return;
  if (!now.on) {
    if (!source.everyMinutes || now.told) return;
    await flawtrail.storage.set("sync", { ...now, told: true });
    throw new Error("Nothing is read yet. See how much it is and start the first sync under Settings → Plugins → ServiceNow CMDB → Sync.");
  }
  if (resting(source, now)) return;
  if (!now.began && (!source.everyMinutes || Date.now() < (now.ended ?? 0) + source.everyMinutes * MINUTE)) return;

  try {
    const o = readSettings(flawtrail);
    const unsaid = mustSay(source, o);
    if (unsaid) throw new Error(unsaid);
    const by = signature(source, o, flawtrail.settings.site);
    if (!now.began || now.by !== by) {
      const again = now.by !== by || !now.good || !now.all || Date.now() - now.all > ALL_AGAIN;
      now = { ...FIRST, on: true, began: Date.now(), ended: now.ended, good: now.good, all: now.all, by, since: again ? "" : from(now.good!) };
    }
    const snow = serviceNow(flawtrail, o, source.fields);
    const customerOf = whose(source, o);
    const until = Date.now() + TURN;
    for (let pages = 0; now.at < o.classes.length; pages++) {
      if (pages >= PAGES || Date.now() > until) {
        await save(flawtrail, { ...now, problem: undefined, rest: undefined });
        return void (await flawtrail.schedules.start("sync"));
      }
      const { table, kind } = o.classes[now.at]!;
      const rows = await snow.page(table, now.after, now.since);
      // A page can be shorter than what was asked for, because the account may not see some. Only an empty one is the end.
      if (!rows.length) now = { ...now, at: now.at + 1, after: "" };
      else {
        now = await take(flawtrail, snow, now, rows, kind, customerOf, o);
        now.after = rows.at(-1)!.sys_id!;
      }
      if (!(await save(flawtrail, now))) return;
    }
    await save(flawtrail, { ...now, began: undefined, rest: undefined, ended: Date.now(), problem: undefined, good: now.began, ...(!now.since && { all: now.began }) });
  } catch (e) {
    await save(flawtrail, { ...now, rest: Date.now() + AFTER_TROUBLE, problem: (e as Error).message });
    throw e;
  }
}
/** False: somebody stopped it in the meantime. */
async function save(flawtrail: Flawtrail, now: Sync): Promise<boolean> {
  if (!(await sync(flawtrail)).on) return false;
  await flawtrail.storage.set("sync", now);
  return true;
}

/** Brings a page in. */
async function take(flawtrail: Flawtrail, snow: ReturnType<typeof serviceNow>, before: Sync, rows: Row[], kind: Settings["classes"][number]["kind"], customerOf: (r: Row) => string | undefined, o: Settings): Promise<Sync> {
  const now = { ...before, read: before.read + rows.length, companies: [...before.companies] };
  // One time for all of a sync: when two items have the same address, it doesn't change with each sync which one counts.
  const at = new Date(now.began!).toISOString();
  const away = rows.filter(snow.isRetired);
  const used = new Set((await snow.inUse(away)).map((r) => `${customerOf(r)} ${r.ip_address}`));
  const by = new Map<string, InventoryAsset[]>();
  for (const r of rows) {
    const customer = customerOf(r);
    if (!customer) {
      now.strangers++;
      const [name = "no company"] = companyOf(r, o);
      if (now.companies.length < 3 && !now.companies.includes(name)) now.companies.push(name.slice(0, 80));
      continue;
    }
    const retired = away.includes(r);
    const asset = readItem(r, kind, at, retired);
    if (!asset) now.refused++;
    else if (!(retired && asset.type === "ip" && used.has(`${customer} ${r.ip_address}`))) by.set(customer, [...(by.get(customer) ?? []), asset]);
  }
  for (const [customer, assets] of by) {
    const r = await flawtrail.inventory.report({ customer, run: `sync ${now.began} ${now.at} ${now.after}`, assets });
    now.news += r.created + r.enriched;
    now.waiting += r.review;
    now.refused += r.rejected;
    for (const p of r.problems.slice(0, 5)) flawtrail.log.info(`${p.what}: ${p.why.join(" ")}`);
  }
  return now;
}

// ── What people see ──

const COUNTS = "counts";
interface Counts {
  by: string;
  items: (number | null)[];
}
/** The screen asks every so often, and ServiceNow shouldn't be asked the same each time. */
async function counted(flawtrail: Flawtrail, snow: ReturnType<typeof serviceNow>, o: Settings, by: string): Promise<(number | null)[]> {
  const known = await flawtrail.storage.get<Counts>(COUNTS);
  if (known?.by === by) return known.items;
  const items: (number | null)[] = [];
  for (const { table } of o.classes) items.push(await snow.count(table));
  await flawtrail.storage.set(COUNTS, { by, items } satisfies Counts, { ttl: 900 });
  return items;
}

const KIND_WORDS = { host: "Address or host", device: "Address or device", application: "Application", domain: "Domain" };

async function overview(flawtrail: Flawtrail): Promise<Overview> {
  const [source, now] = [await flawtrail.inventory.source(), await sync(flawtrail)];
  const how = howItRuns(source, now.on);
  const running = !!now.began && now.on;
  const again = running ? resting(source, now) : 0;
  const results = [
    plural(now.read, now.since ? "changed item" : "item") + " read",
    now.news && `${num(now.news)} with something new`,
    now.waiting && `${num(now.waiting)} waiting for review`,
    now.refused && `${num(now.refused)} that can't be an asset here`,
  ].filter(Boolean).join(", ");
  const seen: Overview = {
    status: running ? (again ? "waiting" : "running") : now.ended ? "done" : "never",
    results: running || now.ended ? results : "",
    ended: now.ended ? new Date(now.ended).toISOString() : null,
    again: again ? new Date(again).toISOString() : null,
    problem: now.problem ?? "",
    ...how,
    notes: now.strangers ? [`${plural(now.strangers, "item")} left out: the company isn't in the plugin's settings, or isn't a customer that was chosen for this source. Such as ${now.companies.join(", ")}.`] : [],
    numbers: [],
    table: { columns: ["Class", "Comes in as", "Items"], rows: [] },
    next: "",
    start: "",
    stop: running ? "Stop" : "",
  };
  // Nothing is asked before a customer was chosen, not even how many there are.
  if (how.blocked) return seen;
  try {
    const o = readSettings(flawtrail);
    seen.blocked = mustSay(source, o);
    if (seen.blocked) return seen;
    const items = await counted(flawtrail, serviceNow(flawtrail, o, source.fields), o, signature(source, o, flawtrail.settings.site));
    const total = items.reduce<number>((n, i) => n + (i ?? 0), 0);
    seen.table.rows = o.classes.map((c, i) => [c.table, KIND_WORDS[c.kind], items[i] === null ? "Unknown" : num(items[i]!)]);
    seen.numbers = [
      { label: "Items in these classes", value: num(total) },
      { label: "Requests for all of them", value: `About ${num(Math.ceil(total / PAGE) + o.classes.length)}` },
    ];
    seen.next = `A sync now reads ${items.includes(null) ? "all items" : plural(total, "item")} in ${plural(o.classes.length, "class", "classes")}. It changes nothing in ServiceNow.${source.everyMinutes ? " By itself it reads what changed, and all of them once a week." : ""}`;
    seen.start = !running ? (now.ended ? "Sync now" : "Start the first sync") : again ? "Try again now" : "";
  } catch (e) {
    seen.problem = (e as Error).message;
  }
  return seen;
}

export default definePlugin({
  schedules: { sync: (_, flawtrail) => turn(flawtrail) },
  calls: {
    overview: (_, flawtrail) => overview(flawtrail),
    async start(_, flawtrail) {
      const now = await sync(flawtrail);
      // After trouble it goes on where it was. Otherwise whoever presses the button gets all of them.
      const next = now.began && now.on ? { ...now, rest: undefined, problem: undefined } : { ...FIRST, on: true, began: Date.now(), ended: now.ended, good: now.good, all: now.all };
      await flawtrail.storage.set("sync", next satisfies Sync);
      await flawtrail.schedules.start("sync");
    },
    async stop(_, flawtrail) {
      const now = await sync(flawtrail);
      await flawtrail.storage.set("sync", { ...now, on: false, told: true, began: undefined, rest: undefined, ended: Date.now() } satisfies Sync);
    },
  },
});
