import type { BackupPlan } from "@flawtrail/core";
import type { Backup, PrismaClient } from "../generated/client";

// Which backups are to be made and how the last ones went. The button in the
// settings and the clock in the worker both add one here; the worker makes it.

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How long to wait after each failed attempt: three attempts in about half an hour. */
export const BACKUP_PAUSES = [2 * MINUTE, 30 * MINUTE];
const KEEP_MS = 90 * DAY;

/** The last moment before now at which it was this time of day on this server. */
export function lastTime(at: number, now = new Date()): Date {
  const d = new Date(now);
  d.setHours(Math.floor(at / 60), at % 60, 0, 0);
  if (d > now) d.setDate(d.getDate() - 1);
  return d;
}

/** Whether somebody works here yet. The first administrator, who hasn't signed in, isn't somebody. */
export async function isUsed(prisma: PrismaClient): Promise<boolean> {
  const some = await Promise.all([prisma.user.findFirst({ where: { kind: "human", passwordOnce: false }, select: { id: true } }), prisma.finding.findFirst({ select: { id: true } }), prisma.engagement.findFirst({ select: { id: true } })]);
  return some.some(Boolean);
}

/**
 * Asks the worker for a backup, or null when one is waiting or being made
 * already. With `unlessSince`, also when there was one after that moment: then
 * several workers can ask, and it is made once.
 */
export async function queueBackup(prisma: PrismaClient, o: { startedById?: string; unlessSince?: Date } = {}): Promise<Backup | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('backup queue'))`;
    const busy = await tx.backup.count({ where: { OR: [{ status: { in: ["queued", "running"] } }, ...(o.unlessSince ? [{ createdAt: { gte: o.unlessSince } }] : [])] } });
    if (busy) return null;
    const row = await tx.backup.create({ data: { startedById: o.startedById ?? null } });
    await tx.job.create({ data: { type: "backup", payload: { backupId: row.id }, maxAttempts: BACKUP_PAUSES.length + 1, createdById: o.startedById ?? null } });
    return row;
  });
}

/** The latest that ended, and the latest that worked. */
export async function latestBackups(prisma: PrismaClient): Promise<{ last: Backup | null; good: Backup | null }> {
  const latest = (status: string[]) => prisma.backup.findFirst({ where: { status: { in: status } }, orderBy: { finishedAt: "desc" } });
  const [last, good] = await Promise.all([latest(["done", "failed"]), latest(["done"])]);
  return { last, good };
}

export async function saveBackupPlan(prisma: PrismaClient, plan: BackupPlan): Promise<void> {
  const data = { plan: plan as object, seenAt: new Date() };
  await prisma.backupPlan.upsert({ where: { id: "backup" }, create: data, update: data });
}

/** What the worker last said, or null when it never did. */
export async function backupPlan(prisma: PrismaClient): Promise<{ plan: BackupPlan; seenAt: Date } | null> {
  const row = await prisma.backupPlan.findUnique({ where: { id: "backup" } });
  return row && { plan: row.plan as unknown as BackupPlan, seenAt: row.seenAt };
}

/** Drops old rows, and returns the ones whose worker died with them, closed as failed. */
export async function tidyBackups(prisma: PrismaClient): Promise<Backup[]> {
  const before = new Date(Date.now() - KEEP_MS);
  await prisma.backup.deleteMany({ where: { createdAt: { lt: before } } });
  await prisma.job.deleteMany({ where: { type: "backup", status: { in: ["done", "failed"] }, finishedAt: { lt: before } } });
  return prisma.$queryRaw<Backup[]>`
    UPDATE "Backup" b SET status = 'failed', error = 'The worker stopped while making it.', "finishedAt" = now() AT TIME ZONE 'UTC'
    WHERE b.status IN ('queued', 'running') AND b."createdAt" < now() AT TIME ZONE 'UTC' - interval '1 minute' AND NOT EXISTS (
      SELECT 1 FROM "Job" j WHERE j.type = 'backup' AND j.status IN ('queued', 'running') AND j.payload->>'backupId' = b.id
    ) RETURNING *`;
}
