import { queueEmails, queuePluginEvents, queueWebhooks, type Job, type PrismaClient } from "@flawtrail/db";
import { LOCK_PAUSES, LockError, giveUp, keyOf, lockAway, unlockAgain, type LockJob, type LockOptions, type UnlockJob } from "@flawtrail/db/lock";
import { log } from "./log";
import type { Pause } from "./queue";

// Locking engagements away and unlocking them. What happens in which order is in
// packages/db/src/lock; this is about the jobs, and what is said when one doesn't work.

export const lockPause: Pause = (attempt) => LOCK_PAUSES[attempt - 1] ?? LOCK_PAUSES.at(-1)!;

export async function runLock(prisma: PrismaClient, job: Job, o: LockOptions = {}): Promise<object> {
  const { engagementId } = job.payload as unknown as LockJob;
  const t0 = Date.now();
  return attempt(prisma, job, engagementId, async () => {
    const { event, contents } = await lockAway(engagementId, o);
    await tell(prisma, event);
    log.info("engagement locked away", { job: job.id, engagement: engagementId, ...contents, ms: Date.now() - t0 });
    return { locked: !!event };
  });
}

export async function runUnlock(prisma: PrismaClient, job: Job, o: LockOptions = {}): Promise<object> {
  const payload = job.payload as unknown as UnlockJob;
  const { engagementId, reading, by } = payload;
  const t0 = Date.now();
  return attempt(prisma, job, engagementId, async () => {
    const key = keyOf(payload);
    // Stopped after it was done, and before it could say so.
    if (!key) return { unlocked: false };
    const { event, back } = await unlockAgain({ engagementId, key, reading, by, jobId: job.id }, o);
    await tell(prisma, event);
    log.info("engagement unlocked", { job: job.id, engagement: engagementId, reading, rows: back?.rows ?? 0, ms: Date.now() - t0 });
    return { unlocked: !!event };
  });
}

/** Tries again when that can help. Otherwise the engagement goes back to what it was, and says why. */
async function attempt(prisma: PrismaClient, job: Job, engagementId: string, work: () => Promise<object>): Promise<object> {
  try {
    return await work();
  } catch (e) {
    const words = e instanceof LockError ? e.message : "Something went wrong. The worker's log has the details.";
    if (!(e instanceof LockError)) log.error("lock error", { job: job.id, engagement: engagementId, error: (e as Error).message });
    if (job.attempts < job.maxAttempts && !(e instanceof LockError && !e.again)) throw new Error(words, { cause: e });
    const event = await giveUp(prisma, engagementId, words, job.id);
    await tell(prisma, event?.id ?? null);
    log.error("lock given up", { job: job.id, type: job.type, engagement: engagementId, error: words });
    return { error: words };
  }
}

/** The audit log has it already. From there it goes to webhooks, plugins and people. */
export async function tell(prisma: PrismaClient, eventId: string | null): Promise<void> {
  const event = eventId ? await prisma.activityEvent.findUnique({ where: { id: eventId } }) : null;
  if (event) await Promise.all([queueWebhooks(prisma, event), queuePluginEvents(prisma, event), queueEmails(prisma, event)]);
}
