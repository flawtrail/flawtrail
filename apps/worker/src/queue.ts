import type { Job, PrismaClient } from "@flawtrail/db";

// The job queue is a Postgres table. Claiming uses SELECT … FOR UPDATE SKIP
// LOCKED, so any number of workers can run side by side without taking the
// same job twice. A worker only claims the job types it knows.
//
// Times are stored in UTC without a zone. now() in SQL has the zone of the
// database, which isn't UTC everywhere, so it is always asked for in UTC.

export async function claimJob(prisma: PrismaClient, workerId: string, types: string[]): Promise<Job | null> {
  const rows = await prisma.$queryRaw<Job[]>`
    UPDATE "Job" SET status = 'running', "lockedAt" = now() AT TIME ZONE 'UTC', "lockedBy" = ${workerId}, attempts = attempts + 1
    WHERE id = (
      SELECT id FROM "Job"
      WHERE status = 'queued' AND "runAfter" <= now() AT TIME ZONE 'UTC' AND type = ANY(${types}::text[])
      ORDER BY "createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *`;
  return rows[0] ?? null;
}

/** Jobs whose worker died mid-way go back to the queue, or fail when out of attempts. */
export async function reclaimStaleJobs(prisma: PrismaClient, staleMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - staleMs);
  return prisma.$executeRaw`
    UPDATE "Job" SET status = CASE WHEN attempts < "maxAttempts" THEN 'queued' ELSE 'failed' END,
      error = CASE WHEN attempts < "maxAttempts" THEN error ELSE 'The worker stopped while working on this.' END,
      "finishedAt" = CASE WHEN attempts < "maxAttempts" THEN NULL ELSE now() AT TIME ZONE 'UTC' END,
      "lockedAt" = NULL, "lockedBy" = NULL
    WHERE status = 'running' AND "lockedAt" < ${cutoff}`;
}

/** Only the worker that has a job may say how it went: one that was away for long can find it in other hands. */
const mine = (job: Job) => ({ id: job.id, lockedBy: job.lockedBy, status: "running" });

export async function completeJob(prisma: PrismaClient, job: Job, result: object): Promise<void> {
  await prisma.job.updateMany({ where: mine(job), data: { status: "done", result, error: null, finishedAt: new Date(), lockedAt: null, lockedBy: null } });
}

/** How long to wait before the next try, given how many have failed. */
export type Pause = (attempt: number) => number;
const SHORT_PAUSE: Pause = (attempt) => 5000 * attempt;

/** A failed attempt: back in the queue after a growing pause, or failed for good. Returns whether it will retry. */
export async function failJob(prisma: PrismaClient, job: Job, message: string, pause: Pause = SHORT_PAUSE): Promise<boolean> {
  const retry = job.attempts < job.maxAttempts;
  await prisma.job.updateMany({
    where: mine(job),
    data: retry
      ? { status: "queued", error: message, runAfter: new Date(Date.now() + pause(job.attempts)), lockedAt: null, lockedBy: null }
      : { status: "failed", error: message, finishedAt: new Date(), lockedAt: null, lockedBy: null },
  });
  return retry;
}

/** Shutting down mid-job: hand it back without spending one of its attempts. */
export async function releaseJob(prisma: PrismaClient, job: Job, workerId: string): Promise<void> {
  await prisma.job.updateMany({
    where: { id: job.id, lockedBy: workerId, status: "running" },
    data: { status: "queued", attempts: { decrement: 1 }, lockedAt: null, lockedBy: null },
  });
}

export async function heartbeat(prisma: PrismaClient, job: Job, workerId: string): Promise<void> {
  await prisma.job.updateMany({ where: { id: job.id, lockedBy: workerId }, data: { lockedAt: new Date() } });
}
