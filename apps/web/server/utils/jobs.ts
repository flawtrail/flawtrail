import { addAll, type Db, json, type Row, sql } from "@flawtrail/db";
import { givingOf } from "@flawtrail/db/inventory";

// The Postgres job queue the worker (apps/worker) consumes with
// SELECT … FOR UPDATE SKIP LOCKED.
export async function enqueueJob(type: "pdf" | "docx" | "inventory-finding", payload: Record<string, unknown>, userId: string | null, tx: Db = db) {
  return tx.Job.create({ type, payload: json(payload), createdById: userId });
}

/**
 * These findings were approved, released, linked to an asset or taken back: the worker then tells the asset inventory, as far
 * as the settings and the engagement allow. It asks again whether it may when it gets to it.
 */
export async function tellInventory(engagement: Pick<Row<"Engagement">, "customerId" | "lock" | "gives">, findingIds: readonly string[], userId: string | null): Promise<void> {
  if (!findingIds.length) return;
  // What was said before is looked after also when nothing new may be said.
  const concerns = (await givingOf(db, "finding", engagement)).mode !== "off" || (await saidBefore(findingIds));
  if (concerns) await addAll(db, "Job", findingIds.map((findingId) => ({ type: "inventory-finding", payload: json({ findingId }), createdById: userId })));
}
const saidBefore = async (ids: readonly string[]) => (await db.rows(sql`SELECT count(*)::int AS n FROM "InventoryFact" WHERE origin->>'findingId' = ANY(${[...ids]}::text[])`, { n: "int" }))[0]!.n > 0;
