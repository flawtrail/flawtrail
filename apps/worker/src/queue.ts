import { json, plus, sql, type Db, type Row } from "@flawtrail/db";

// The job queue is a Postgres table. Claiming uses SELECT … FOR UPDATE SKIP
// LOCKED, so any number of workers can run side by side without taking the
// same job twice. A worker only claims the job types it knows.
//
// Times are stored in UTC without a zone. now() in SQL has the zone of the
// database, which isn't UTC everywhere, so it is always asked for in UTC.

const JOB = {
  id: "text", type: "text", status: "text", payload: "json", result: "json?", error: "text?", attempts: "int", maxAttempts: "int",
  runAfter: "date", lockedAt: "date?", lockedBy: "text?", createdById: "text?", createdAt: "date", finishedAt: "date?",
} as const;

export async function claimJob(db: Db, workerId: string, types: string[]): Promise<Row<"Job"> | null> {
  const [job] = await db.rows(
    sql`
    UPDATE "Job" SET status = 'running', "lockedAt" = now() AT TIME ZONE 'UTC', "lockedBy" = ${workerId}, attempts = attempts + 1
    WHERE id = (
      SELECT id FROM "Job"
      WHERE status = 'queued' AND "runAfter" <= now() AT TIME ZONE 'UTC' AND type = ANY(${types}::text[])
      ORDER BY "createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *`,
    JOB,
  );
  return job ?? null;
}

/** Jobs whose worker died mid-way go back to the queue, or fail when out of attempts. */
export async function reclaimStaleJobs(db: Db, staleMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - staleMs);
  return db.run(sql`
    UPDATE "Job" SET status = CASE WHEN attempts < "maxAttempts" THEN 'queued' ELSE 'failed' END,
      error = CASE WHEN attempts < "maxAttempts" THEN error ELSE 'The worker stopped while working on this.' END,
      "finishedAt" = CASE WHEN attempts < "maxAttempts" THEN NULL ELSE now() AT TIME ZONE 'UTC' END,
      "lockedAt" = NULL, "lockedBy" = NULL
    WHERE status = 'running' AND "lockedAt" < ${cutoff}`);
}

/** Only the worker that has a job may say how it went: one that was away for long can find it in other hands. */
const mine = (job: Row<"Job">) => ({ id: job.id, lockedBy: job.lockedBy, status: "running" });

export async function completeJob(db: Db, job: Row<"Job">, result: object): Promise<void> {
  await db.Job.where(mine(job)).updateAndCount({ status: "done", result: json(result), error: null, finishedAt: new Date(), lockedAt: null, lockedBy: null });
}

/** How long to wait before the next try, given how many have failed. */
export type Pause = (attempt: number) => number;
const SHORT_PAUSE: Pause = (attempt) => 5000 * attempt;

/** A failed attempt: back in the queue after a growing pause, or failed for good. Returns whether it will retry. */
export async function failJob(db: Db, job: Row<"Job">, message: string, pause: Pause = SHORT_PAUSE): Promise<boolean> {
  const retry = job.attempts < job.maxAttempts;
  const next = retry ? { status: "queued", runAfter: new Date(Date.now() + pause(job.attempts)) } : { status: "failed", finishedAt: new Date() };
  await db.Job.where(mine(job)).updateAndCount({ ...next, error: message, lockedAt: null, lockedBy: null });
  return retry;
}

/** Shutting down mid-job: hand it back without spending one of its attempts. */
export async function releaseJob(db: Db, job: Row<"Job">, workerId: string): Promise<void> {
  await db.Job.where({ id: job.id, lockedBy: workerId, status: "running" }).updateAndCount((j) => ({ status: "queued", attempts: plus(j.attempts, -1), lockedAt: null, lockedBy: null }));
}

export async function heartbeat(db: Db, job: Row<"Job">, workerId: string): Promise<void> {
  await db.Job.where({ id: job.id, lockedBy: workerId }).updateAndCount({ lockedAt: new Date() });
}
