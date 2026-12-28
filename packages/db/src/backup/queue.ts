import type { BackupPlan } from "@flawtrail/core";
import { and, or } from "@prisma/orm-postgres/orm-client";
import type { Db, Row } from "../client";
import { count, json, nothing } from "../query";
import { sql } from "../sql";

type Backup = Row<"Backup">;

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
export async function isUsed(db: Db): Promise<boolean> {
  const some = await Promise.all([db.User.where({ kind: "human", passwordOnce: false }).select("id").first(), db.Finding.select("id").first(), db.Engagement.select("id").first()]);
  return some.some(Boolean);
}

/**
 * Asks the worker for a backup, or null when one is waiting or being made
 * already. With `unlessSince`, also when there was one after that moment: then
 * several workers can ask, and it is made once.
 */
export async function queueBackup(db: Db, o: { startedById?: string; unlessSince?: Date } = {}): Promise<Backup | null> {
  return db.transaction(async (tx) => {
    await tx.run(sql`SELECT pg_advisory_xact_lock(hashtext('backup queue'))`);
    const busy = await count(tx.Backup.where((b) => or(b.status.in(["queued", "running"]), o.unlessSince ? b.createdAt.gte(o.unlessSince) : nothing())));
    if (busy) return null;
    const row = await tx.Backup.create({ startedById: o.startedById ?? null });
    await tx.Job.create({ type: "backup", payload: { backupId: row.id }, maxAttempts: BACKUP_PAUSES.length + 1, createdById: o.startedById ?? null });
    return row;
  });
}

/** The latest that ended, and the latest that worked. */
export async function latestBackups(db: Db): Promise<{ last: Backup | null; good: Backup | null }> {
  const latest = (status: string[]) => db.Backup.where((b) => b.status.in(status)).orderBy((b) => b.finishedAt.desc()).first();
  const [last, good] = await Promise.all([latest(["done", "failed"]), latest(["done"])]);
  return { last, good };
}

export async function saveBackupPlan(db: Db, plan: BackupPlan): Promise<void> {
  const data = { plan: json(plan), seenAt: new Date() };
  await db.BackupPlan.upsert({ create: data, update: data, conflictOn: ["id"] });
}

/** What the worker last said, or null when it never did. */
export async function backupPlan(db: Db): Promise<{ plan: BackupPlan; seenAt: Date } | null> {
  const row = await db.BackupPlan.first({ id: "backup" });
  return row && { plan: row.plan as unknown as BackupPlan, seenAt: row.seenAt };
}

/** Drops old rows, and returns the ones whose worker died with them, closed as failed. */
export async function tidyBackups(db: Db): Promise<Backup[]> {
  const before = new Date(Date.now() - KEEP_MS);
  await db.Backup.where((b) => b.createdAt.lt(before)).deleteAndCount();
  await db.Job.where((j) => and(j.type.eq("backup"), j.status.in(["done", "failed"]), j.finishedAt.lt(before))).deleteAndCount();
  const lost = await db.rows(
    sql`
    UPDATE "Backup" b SET status = 'failed', error = 'The worker stopped while making it.', "finishedAt" = now() AT TIME ZONE 'UTC'
    WHERE b.status IN ('queued', 'running') AND b."createdAt" < now() AT TIME ZONE 'UTC' - interval '1 minute' AND NOT EXISTS (
      SELECT 1 FROM "Job" j WHERE j.type = 'backup' AND j.status IN ('queued', 'running') AND j.payload->>'backupId' = b.id
    ) RETURNING b.id`,
    { id: "text" },
  );
  return db.Backup.where((b) => b.id.in(lost.map((l) => l.id))).all();
}
