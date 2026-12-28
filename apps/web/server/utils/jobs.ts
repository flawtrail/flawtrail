import { type Db, json } from "@flawtrail/db";

// The Postgres job queue the worker (apps/worker) consumes with
// SELECT … FOR UPDATE SKIP LOCKED.
export async function enqueueJob(type: "pdf" | "docx", payload: Record<string, unknown>, userId: string | null, tx: Db = db) {
  return tx.Job.create({ type, payload: json(payload), createdById: userId });
}
