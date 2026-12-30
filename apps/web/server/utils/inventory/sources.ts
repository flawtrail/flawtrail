import { OWN_INVENTORY, reaches, type IntakeCounts, type SourceKind } from "@flawtrail/core/inventory";
import { count, only, or, nothing, sql, type Row, type Where } from "@flawtrail/db";
import { wasCutOff, withRules, type Source } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";
import { pluginSource } from "../plugins/inventory";
import { reviewable } from "./review";

// Where the inventory gets what it knows from, and how that goes. Somebody who doesn't manage it sees what concerns the
// inventories that they can open, and numbers only when they see all assets there: a number tells about the others too.

interface Whose {
  /** "own" for the organisation's own. */
  id: string;
  /** Empty for the organisation's own: the page has a word for it. */
  name: string;
}
export async function theirInventories(user: SessionUser): Promise<Whose[]> {
  const customers = await db.Customer.where(inventoryCustomers(user)).orderBy((c) => c.name.asc()).select("id", "name").all();
  return [...(inInventory(user, null) ? [{ id: OWN_INVENTORY, name: "" }] : []), ...customers];
}
export const runsOf = (these: Whose[]): Where<"InventoryRun"> => (r) => or(r.customerId.in(these.map((c) => c.id).filter((id) => id !== OWN_INVENTORY)), these.some((c) => c.id === OWN_INVENTORY) ? r.customerId.isNull() : nothing());
const seesNumbers = (user: SessionUser) => seesAllAssets(user) || inventoryMay(user).manage;

export interface RunOnPage {
  id: string;
  customer: Whose;
  state: "queued" | "running" | "done" | "failed" | "stopped";
  fileName: string;
  format: string;
  by: string;
  createdAt: string;
  finishedAt: string | null;
  /** Null for those who don't see all assets. */
  counts: IntakeCounts | null;
  total: number;
  done: number;
  error: string;
}
export async function runsOnPage(user: SessionUser, runs: Row<"InventoryRun">[], these: Whose[]): Promise<RunOnPage[]> {
  const people = await db.User.where((u) => u.id.in(runs.flatMap((r) => r.startedById ?? []))).select("id", "name").all();
  const all = seesNumbers(user);
  return runs.map((r) => ({
    id: r.id,
    customer: { id: r.customerId ?? OWN_INVENTORY, name: these.find((c) => c.id === (r.customerId ?? OWN_INVENTORY))?.name ?? "" },
    state: wasCutOff(r) ? "stopped" : (r.state as RunOnPage["state"]), fileName: r.fileName, format: r.format, by: people.find((p) => p.id === r.startedById)?.name ?? "",
    createdAt: r.createdAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null,
    counts: all ? (r.counts as unknown as IntakeCounts) : null, total: all ? r.total : 0, done: all ? r.done : 0, error: all ? r.error : "",
  }));
}

export interface SourceOnPage {
  id: string;
  kind: SourceKind;
  name: string;
  state: "active" | "paused" | "disconnected";
  /** The plugin behind it, while it is installed. */
  plugin: string | null;
  /** It may send to the inventory that the page is about. */
  here: boolean;
  /** Whose inventories it reaches, of those that this person can open. `all`: every one, also of customers that come later. `more`: how many besides. */
  reach: { all: boolean; names: Whose[]; more: number };
  /** What counts at once, what waits, and what it may not say. */
  may: { creates: string; sees: string; exposure: string; tags: string; others: string; fields: { key: string; label: string; mode: string }[]; leads: { key: string; label: string }[] };
  types: string[];
  staleDays: number;
  everyMinutes: number;
  lastRunAt: string | null;
  lastGoodAt: string | null;
  nextAt: string | null;
  problem: string;
  /** Assets here that it knows, and those of them that it hasn't said anything about for longer than it should. */
  assets: number | null;
  stale: number | null;
  waiting: number | null;
  /** It can be asked again now. */
  retry: boolean;
  runs: RunOnPage[];
}

/** The sources of an inventory, or one of them. */
export async function sourcesOnPage(user: SessionUser, customerId: string | null, id?: string): Promise<SourceOnPage[]> {
  const { manage, review } = inventoryMay(user);
  const these = await theirInventories(user);
  const all = (await db.InventorySource.where((s) => (id ? s.id.eq(id) : s.kind.neq("manual"))).orderBy((s) => s.name.asc()).all()).map(withRules);
  const pluginIds = all.filter((s) => s.kind === "plugin").map((s) => s.key.slice(pluginSource("").length));
  const [sent, numbers, waiting, labels, turns, plugins] = await Promise.all([
    // Also what it sent before somebody took an inventory away from it.
    db.rows(sql`SELECT "sourceId" AS id, "customerId" AS customer, max("createdAt") AS last, max("finishedAt") FILTER (WHERE state = 'done') AS good FROM ${only("InventoryRun", runsOf(these))} GROUP BY 1, 2`, { id: "text", customer: "text?", last: "date", good: "date?" }),
    seesNumbers(user) ? numbersOf(user, customerId, all) : null,
    review ? db.rows(sql`SELECT "sourceId" AS id, count(*)::int AS n FROM ${only("InventoryProposal", await reviewable(user, customerId))} GROUP BY 1`, { id: "text", n: "int" }) : null,
    db.FieldDefinition.where({ entity: "asset" }).select("key", "label").all(),
    db.PluginSchedule.where((s) => s.pluginId.in(pluginIds)).select("pluginId", "nextRunAt").all(),
    db.Plugin.where((p) => p.id.in(pluginIds)).select("id", "enabled").all(),
  ]);
  const label = (key: string) => ({ key, label: labels.find((l) => l.key === key)?.label ?? "" });
  const latest = (list: (Date | null)[]) => list.reduce((a, b) => (b && (!a || b > a) ? b : a), null);
  const theirs = all.filter((s) => manage || these.some((c) => reaches(s.may.customers, whose(c.id))) || sent.some((r) => r.id === s.id));
  const runs = await Promise.all(theirs.map((s) => (id ? [] : db.InventoryRun.where({ sourceId: s.id, customerId }).orderBy((r) => r.createdAt.desc()).limit(3).all())));
  const shown = await runsOnPage(user, runs.flat(), these);
  return theirs
    .map((s, i): SourceOnPage => {
      const { creates, sees, exposure, tags, others, fields, leads, types, staleDays, everyMinutes, customers } = s.may;
      const mine = sent.filter((r) => r.id === s.id);
      const everywhere = reaches(customers, "");
      const names = everywhere ? [] : these.filter((c) => customers.includes(c.id));
      const next = turns.filter((t) => pluginSource(t.pluginId) === s.key).map((t) => t.nextRunAt);
      const plugin = plugins.find((p) => pluginSource(p.id) === s.key);
      const works = s.state === "active" && next.length > 0 && !!plugin?.enabled;
      return {
        id: s.id, kind: s.kind as SourceKind, name: s.name, state: s.state as SourceOnPage["state"], plugin: plugin?.id ?? null,
        here: s.state !== "disconnected" && reaches(customers, customerId),
        reach: { all: everywhere, names, more: manage && !everywhere ? customers.length - names.length : 0 },
        may: { creates, sees, exposure, tags, others, fields: Object.entries(fields).map(([key, mode]) => ({ ...label(key), mode })), leads: leads.map(label) },
        types, staleDays, everyMinutes,
        lastRunAt: (manage ? s.lastRunAt : latest(mine.map((r) => r.last)))?.toISOString() ?? null,
        lastGoodAt: (manage ? s.lastGoodAt : latest(mine.map((r) => r.good)))?.toISOString() ?? null,
        nextAt: works && everyMinutes ? nextOf(s, next).toISOString() : null,
        // It can be about a customer that they don't know of.
        problem: manage ? s.problem : "",
        assets: numbers && (numbers.get(s.id)?.n ?? 0), stale: numbers && (numbers.get(s.id)?.stale ?? 0), waiting: waiting && (waiting.find((w) => w.id === s.id)?.n ?? 0),
        retry: manage && works && !!s.problem,
        runs: shown.filter((r) => runs[i]!.some((x) => x.id === r.id)),
      };
    })
    .sort((a, b) => Number(b.here) - Number(a.here) || Number(!!b.assets || b.runs.length > 0) - Number(!!a.assets || a.runs.length > 0) || Number(a.state === "disconnected") - Number(b.state === "disconnected"));
}
const whose = (id: string) => (id === OWN_INVENTORY ? null : id);

/** A plugin looks at the clock each time that it has a turn. */
const nextOf = (s: Source, turns: Date[]): Date => {
  const turn = new Date(Math.min(...turns.map((t) => t.getTime())));
  const due = new Date((s.lastGoodAt?.getTime() ?? 0) + s.may.everyMinutes * 60_000);
  return due > turn ? due : turn;
};

/** How many assets here each of them says something about, and about how many it has been quiet for longer than it should. */
async function numbersOf(user: SessionUser, customerId: string | null, sources: Source[]): Promise<Map<string, { n: number; stale: number }>> {
  const rows = await db.rows(
    sql`WITH here AS (SELECT id FROM ${only("InventoryAsset", (a) => a.customerId.eq(customerId))} WHERE "mergedIntoId" IS NULL AND state = 'active' AND id IN (SELECT id FROM ${only("InventoryAsset", inventoryScope(user))}))
      SELECT x.id, count(*)::int AS n, count(*) FILTER (WHERE s.days > 0 AND x.last < (now() AT TIME ZONE 'UTC') - make_interval(days => s.days))::int AS stale FROM (
        SELECT "sourceId" AS id, "assetId", max(at) AS last FROM (
          SELECT "sourceId", "assetId", "observedAt" AS at FROM "InventoryFact" WHERE NOT held UNION ALL SELECT "sourceId", "assetId", "lastAt" FROM "InventoryObservation"
        ) said WHERE "assetId" IN (SELECT id FROM here) GROUP BY 1, 2
      ) x JOIN unnest(${sources.map((s) => s.id)}::text[], ${sources.map((s) => s.may.staleDays)}::int[]) AS s(id, days) ON s.id = x.id GROUP BY 1`,
    { id: "text", n: "int", stale: "int" },
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/** A source that they may know about, or 404. */
export async function requireSource(user: SessionUser, id: string): Promise<Source> {
  const row = await db.InventorySource.first({ id });
  const source = row && row.kind !== "manual" ? withRules(row) : null;
  const these = await theirInventories(user);
  const known = !!source && (inventoryMay(user).manage || these.some((c) => reaches(source.may.customers, whose(c.id))) || (await count(db.InventoryRun.where({ sourceId: id }).where(runsOf(these)))) > 0);
  if (!known) throw sayError(404, "missing.source");
  return source!;
}
