import type { IntakeCounts, IntakeResult } from "@flawtrail/core/inventory";
import { noCounts } from "@flawtrail/core/inventory";
import type { Db, Row } from "../client";
import { newId } from "../ids";
import { addAll, json } from "../query";
import { sql } from "../sql";
import { InventoryError, takeIn, type Delivery } from "./intake";

// A delivery with a name, that people find again under Sources: what came, from whom, and what became of it.

/** What is kept of those that didn't simply go in. */
const PROBLEMS = 500;
const CUT_OFF_MS = 10 * 60_000;
/** One that is running and didn't get on for so long was cut off: the server stopped, or the worker did. */
export const wasCutOff = (run: Pick<Row<"InventoryRun">, "state" | "createdAt" | "progressAt">): boolean => run.state === "running" && Date.now() - (run.progressAt ?? run.createdAt).getTime() >= CUT_OFF_MS;

export interface Named {
  /** What the sender calls this delivery. The same one again changes nothing. */
  externalId?: string | null;
  format?: string;
  fileName?: string;
}
export interface Delivered {
  run: Row<"InventoryRun">;
  counts: IntakeCounts;
  results: IntakeResult[];
  /** It had come in before. */
  again: boolean;
}

/** The run for a delivery: a new one, or the one that was cut off or failed. `again`: this one is done. */
export async function openRun(db: Db, d: Pick<Delivery, "source" | "customerId" | "byId"> & Named, total: number, state: "running" | "queued" = "running"): Promise<{ run: Row<"InventoryRun">; again: boolean }> {
  const id = newId();
  const row = { id, sourceId: d.source.id, customerId: d.customerId, externalId: d.externalId || null, format: d.format ?? "", fileName: (d.fileName ?? "").slice(0, 300), state, total, startedById: d.byId ?? null };
  if (await addAll(db, "InventoryRun", [row], { skip: true })) return { run: (await db.InventoryRun.first({ id }))!, again: false };
  const run = (await db.InventoryRun.where({ sourceId: d.source.id, externalId: d.externalId! }).first())!;
  if (run.customerId !== d.customerId) throw new InventoryError(`${d.source.name} already used the id ${d.externalId} for something else. Give this delivery one of its own.`);
  if (run.state === "done") return { run, again: true };
  if (run.state === "running" && !wasCutOff(run)) throw new InventoryError("This delivery is still being read. Try again in a few minutes.");
  await db.InventoryRun.where({ id: run.id }).updateFirst({ state, total, done: 0, error: "", createdAt: new Date(), progressAt: null, startedById: row.startedById });
  return { run: { ...run, state, total }, again: false };
}

export async function deliver(db: Db, d: Omit<Delivery, "runId" | "preview" | "onProgress"> & Named): Promise<Delivered> {
  const { run, again } = await openRun(db, d, d.assets.length);
  if (again) return { run, counts: { ...noCounts(), ...(run.counts as object) }, results: [], again };
  return { ...(await finishRun(db, run, d)), again: false };
}

/** Takes in what a run is about, and writes down how that went. */
export async function finishRun(db: Db, run: Row<"InventoryRun">, d: Omit<Delivery, "runId" | "preview" | "onProgress">): Promise<Omit<Delivered, "again">> {
  const { source } = d;
  try {
    const { counts, results } = await takeIn(db, {
      ...d,
      runId: run.id,
      onProgress: async (done, counts) => void (await db.InventoryRun.where({ id: run.id }).updateFirst({ done, counts: json({ ...counts }), progressAt: new Date() })),
    });
    // Without this PostgreSQL goes on for a minute as if the tables were as small as before, and the pages are slow for that long.
    if (counts.created >= 500) await db.run(sql`ANALYZE "InventoryAsset", "InventoryService", "InventoryContact", "InventoryChange", "InventoryRelation", "InventoryDns"`);
    const problems = results.filter((r) => r.why.length).sort((a, b) => Number(b.result === "rejected") - Number(a.result === "rejected")).slice(0, PROBLEMS);
    const now = new Date();
    await db.InventoryRun.where({ id: run.id }).updateFirst({ state: "done", done: d.assets.length, counts: json({ ...counts }), problems: json(problems), finishedAt: now });
    await db.InventorySource.where({ id: source.id }).updateFirst({ lastRunAt: now, lastGoodAt: now, problem: "" });
    return { run: { ...run, state: "done", counts: json({ ...counts }), finishedAt: now }, counts, results };
  } catch (e) {
    await failRun(db, run, source.id, e instanceof InventoryError ? e.message : "It stopped halfway because of an error. What was already read stays; sending it again continues.");
    throw e;
  }
}
export async function failRun(db: Db, run: Pick<Row<"InventoryRun">, "id">, sourceId: string, error: string): Promise<void> {
  const now = new Date();
  await db.InventoryRun.where({ id: run.id }).updateFirst({ state: "failed", error: error.slice(0, 500), finishedAt: now });
  await db.InventorySource.where({ id: sourceId }).updateFirst({ lastRunAt: now, problem: error.slice(0, 500) });
}
