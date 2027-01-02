import { canonical } from "@flawtrail/core/inventory";
import { allOf, and, anyOf, hasSome, joined, json, not, only, sql, type On, type Row, type Where } from "@flawtrail/db";
import { BULK_AT_ONCE, BULK_JOB, lockInventory, setState, tagAssets, type BulkChange, type BulkJob, type BulkProgress } from "@flawtrail/db/inventory";
import { z } from "zod";
import type { SessionUser } from "../auth";
import { byPerson, filterSchema } from "../inventory";
import { assetsFor } from "./where";

// Changing many assets at once: those that were ticked, or all that a list shows. A few thousand are changed while
// somebody waits. More are changed by the worker's hand, a part at a time, and the page says how far it is.

export const targetSchema = z.union([
  z.object({ ids: z.array(z.string().max(64)).min(1).max(1000) }),
  z.object({ customer: z.string().min(1).max(64), filters: filterSchema }),
]);
type Target = z.output<typeof targetSchema>;
type Assets = Where<"InventoryAsset">;

/** The assets they mean, of those they can see. All of one customer: the policy and the history are kept for each. */
export async function targetsOf(user: SessionUser, t: Target): Promise<{ which: Assets; customerId: string | null }> {
  if ("customer" in t) {
    const customerId = await requireInventoryOf(user, t.customer);
    return { which: await assetsFor(user, customerId, t.filters), customerId };
  }
  const which: Assets = allOf(inventoryScope(user), (a: On<"InventoryAsset">) => and(a.id.in(t.ids), a.mergedIntoId.isNull()));
  const whose = await db.InventoryAsset.where(which).distinct("customerId").select("customerId").all();
  if (!whose.length) throw sayError(404, "inventory.noAssets");
  if (whose.length > 1) throw sayError(400, "inventory.customerFixed");
  return { which, customerId: whose[0]!.customerId };
}

/** What each part of a change is for: the assets that don't have it yet. */
async function needing(customerId: string | null, change: BulkChange): Promise<Assets[]> {
  if ("state" in change) return [(a) => a.state.neq(change.state)];
  // PCI and pci are one tag.
  const lists = sql`SELECT DISTINCT tags AS list FROM ${only("InventoryAsset", (a) => a.customerId.eq(customerId))}`;
  const all = (await db.rows(sql`SELECT DISTINCT unnest(list) AS tag FROM (${lists}) x`, { tag: "text" })).map((r) => r.tag);
  const has = (tag: string): Assets => {
    const called = all.filter((t) => t.toLowerCase() === tag.toLowerCase());
    return (a) => hasSome(a.tags, called);
  };
  return [...change.add.map((t): Assets => (a) => not(has(t)(a))), ...change.remove.map(has)];
}

export interface Bulk {
  which: Assets;
  customerId: string | null;
  /** How many fit, how many of them change, and how many each part of the change is for. */
  total: number;
  changes: number;
  each: number[];
  /** The ones that change. */
  touched: Assets;
}
export async function bulkOf(user: SessionUser, target: Target, change: BulkChange): Promise<Bulk> {
  const { which, customerId } = await targetsOf(user, target);
  const needs = await needing(customerId, change);
  const touched = allOf(which, anyOf(...needs));
  const count = (rule: Assets) => sql`(SELECT count(*) FROM ${only("InventoryAsset", rule)})`;
  // One part says as much as all of them together.
  const rules = [which, touched, ...(needs.length > 1 ? needs.map((n) => allOf(which, n)) : [])];
  const [row] = await db.rows(sql`SELECT json_build_array(${joined(rules.map(count), ", ")}) AS n`, { n: "json" });
  const [total, changes, ...each] = row!.n as number[];
  if (!total) throw sayError(404, "inventory.noAssets");
  return { which, customerId, total, changes: changes!, each: needs.length > 1 ? each : [changes!], touched };
}

/** Does it, or gives it to the worker when there are many. Answers with that job, and with what the audit log says when it is new. */
export async function changeAll(user: SessionUser, target: Target, change: BulkChange, bulk: Bulk): Promise<{ job: string | null; said: { entityId: string | null; metadata: Record<string, unknown> } | null }> {
  const named = await db.InventoryAsset.where(bulk.touched).orderBy((a) => a.id.asc()).limit(50).select("id", "key").all();
  const many = "filters" in target && bulk.changes > BULK_AT_ONCE;
  const job = many ? await queueBulk(user, { customerId: bulk.customerId, filters: target.filters, change, total: bulk.changes }) : null;
  if (!many) await changePart(user, bulk.customerId, change, bulk.touched);
  if (job && !job.created) return { job: job.id, said: null };
  const one = bulk.changes === 1 ? named[0] : undefined;
  return { job: job?.id ?? null, said: { entityId: one?.id ?? null, metadata: { name: one?.key ?? `${bulk.changes} assets`, assets: named.map((a) => a.key), count: bulk.changes } } };
}

/** Changes these, or as many of them as go at once. Answers with their ids, in order. */
async function changePart(user: SessionUser, customerId: string | null, change: BulkChange, touched: Assets, job?: { id: string; far: BulkProgress }): Promise<string[]> {
  const by = await byPerson(user);
  return db.transaction(
    async (tx) => {
      // Whatever else changes this inventory waits, so what is read here is still so when it is written.
      await lockInventory(tx, customerId);
      const some = await tx.InventoryAsset.where(touched).orderBy((a) => a.id.asc()).limit(BULK_AT_ONCE).select("id", "customerId", "state", "winners", "revision").all();
      if ("state" in change) await setState(tx, some, change.state, by);
      else await tagAssets(tx, some.map((a) => a.id), change, by);
      const ids = some.map((a) => a.id);
      // With the change itself, so nothing is counted twice when the worker has to begin again.
      if (job && ids.length) await keepProgress(tx, job.id, { done: job.far.done + ids.length, last: ids.at(-1)! });
      return ids;
    },
    { timeout: 120_000 },
  );
}

// ── By the worker's hand ──

const waiting = ["queued", "running"];
const keepProgress = (on: Pick<typeof db, "run">, id: string, far: Partial<BulkProgress>) => on.run(sql`UPDATE "Job" SET result = coalesce(result, '{}'::jsonb) || ${JSON.stringify(far)}::jsonb WHERE id = ${id}`);

/** Asked for twice, it is one job. */
async function queueBulk(user: SessionUser, payload: BulkJob): Promise<{ id: string; created: boolean }> {
  const asked = ({ customerId, filters, change }: BulkJob) => canonical({ customerId, filters, change });
  const same = (await jobsOf(user, payload.customerId)).find((j) => asked(j.payload as unknown as BulkJob) === asked(payload));
  return same ? { id: same.id, created: false } : { id: (await db.Job.create({ type: BULK_JOB, payload: json(payload), createdById: user.id })).id, created: true };
}
async function jobsOf(user: SessionUser, customerId: string | null) {
  const jobs = await db.Job.where((j) => and(j.type.eq(BULK_JOB), j.status.in(waiting), j.createdById.eq(user.id))).orderBy((j) => j.createdAt.asc()).all();
  return jobs.filter((j) => (j.payload as unknown as BulkJob).customerId === customerId);
}

export interface BulkState {
  id: string;
  change: BulkChange;
  state: "working" | "done" | "stopped" | "failed";
  done: number;
  total: number;
}
const stateOf = (job: Row<"Job">): BulkState => {
  const { change, total } = job.payload as unknown as BulkJob;
  const { done = 0, ended } = (job.result ?? {}) as Partial<BulkProgress>;
  return { id: job.id, change, state: waiting.includes(job.status) ? "working" : job.status === "failed" || ended === "refused" ? "failed" : ended ? "stopped" : "done", done, total };
};
/** What this person is still changing in this inventory. */
export const bulksOf = async (user: SessionUser, customerId: string | null): Promise<BulkState[]> => (await jobsOf(user, customerId)).map(stateOf);
export async function bulkState(user: SessionUser, id: string): Promise<BulkState> {
  const job = await db.Job.where({ id, type: BULK_JOB, createdById: user.id }).first();
  if (!job) throw sayError(404, "missing.job");
  return stateOf(job);
}
/** What was changed stays so. The part that is under way is finished first. */
export async function stopBulk(user: SessionUser, id: string): Promise<BulkState> {
  await bulkState(user, id);
  await db.run(sql`UPDATE "Job" SET status = 'done', "finishedAt" = now() AT TIME ZONE 'UTC', result = coalesce(result, '{}'::jsonb) || '{"ended": "stopped"}'::jsonb WHERE id = ${id} AND status = ANY(${waiting}::text[])`);
  return bulkState(user, id);
}

/** The next part, for the worker. What somebody may is looked at again each time. */
export async function nextPart(id: string): Promise<{ more: boolean; far: BulkProgress }> {
  const job = await db.Job.where({ id, type: BULK_JOB }).first();
  if (!job) throw sayError(404, "missing.job"); // stays English: the worker reads it
  const far: BulkProgress = { done: 0, last: "", ...(job.result as Partial<BulkProgress> | null) };
  if (job.status !== "running" || far.ended) return { more: false, far };
  const p = job.payload as unknown as BulkJob;
  const person = await db.User.where({ id: job.createdById ?? "" }).with(ACCOUNT).first();
  const user = person?.isActive ? accountOf(person) : null;
  if (!user || !inventoryMay(user).edit || !inInventory(user, p.customerId)) return { more: false, far: { ...far, ended: "refused" } };
  const which = await assetsFor(user, p.customerId, filterSchema.parse(p.filters));
  // Those that came later weren't meant. And each is changed once, also when it fits again right after.
  const left: Assets = (a) => and(a.id.gt(far.last), a.createdAt.lt(job.createdAt));
  const ids = await changePart(user, p.customerId, p.change, allOf(which, anyOf(...(await needing(p.customerId, p.change))), left), { id, far });
  return { more: ids.length === BULK_AT_ONCE, far: ids.length ? { done: far.done + ids.length, last: ids.at(-1)! } : far };
}
