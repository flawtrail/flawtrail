import { backupProblem, missingWords, type BackupPlan } from "@flawtrail/core";
import { BACKUP_PAUSES, CheckError, isUsed, lastTime, latestBackups, queueBackup, queueEmails, queueWebhooks, recordCheck, s3Settings, saveBackupPlan, tidyBackups, type Backup, type Job, type PrismaClient } from "@flawtrail/db";
import { BACKUP_DEFAULTS, BackupError, backupSettings, backupWords, makeBackup, type BackupSettings } from "@flawtrail/db/backup";
import { log } from "./log";
import type { Pause } from "./queue";

// The nightly backup. Only the worker has the settings for it; it tells the web
// app what it is set up to do, and how each one went.

export const backupPause: Pause = (attempt) => BACKUP_PAUSES[attempt - 1] ?? BACKUP_PAUSES.at(-1)!;

/** How often the place is asked whether it is still there, so it isn't found out at night. */
const PROBE_EVERY_MS = 10 * 60_000;

function settings(): { settings: BackupSettings | null; problem: string | null } {
  try {
    return { settings: backupSettings(), problem: null };
  } catch (e) {
    return { settings: null, problem: backupWords(e) ?? "Something in the settings is wrong." };
  }
}

function planOf({ settings: s, problem }: ReturnType<typeof settings>): BackupPlan {
  const at = s?.at ?? 0;
  return {
    place: s && { kind: s.place.kind, label: s.place.label },
    problem,
    time: s ? `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}` : BACKUP_DEFAULTS.time,
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    days: s?.days ?? BACKUP_DEFAULTS.days,
    weeks: s?.weeks ?? BACKUP_DEFAULTS.weeks,
    uploadsElsewhere: !!s3Settings(process.env),
    sameBucket: s?.sameBucket ?? false,
  };
}

export async function runBackup(prisma: PrismaClient, job: Job): Promise<object> {
  const { backupId } = job.payload as { backupId: string };
  const { count } = await prisma.backup.updateMany({ where: { id: backupId, status: { in: ["queued", "running"] } }, data: { status: "running" } });
  if (!count) return { made: false };
  const t0 = Date.now();
  try {
    const { settings: s, problem } = settings();
    if (!s) throw new BackupError(problem ?? "Backups aren't set up.");
    const { good } = await latestBackups(prisma);
    const made = await makeBackup(s);
    const row = await prisma.backup.update({ where: { id: backupId }, data: { ...made, status: "done", finishedAt: new Date() } });
    // Not every night again for the same ones.
    if (made.missing > (good?.missing ?? 0)) await tell(prisma, row, "backup_incomplete", missingWords(made.missing)).catch((e) => log.error("backup error", { job: job.id, error: (e as Error).message }));
    log.info("backup made", { job: job.id, ...made, ms: Date.now() - t0 });
    return { made: true };
  } catch (e) {
    const words = backupWords(e);
    if (!words) log.error("backup error", { job: job.id, error: (e as Error).message });
    const error = words ?? "Something went wrong. The worker's log has the details.";
    const last = job.attempts >= job.maxAttempts;
    const row = await prisma.backup.update({ where: { id: backupId }, data: { status: last ? "failed" : "queued", error, finishedAt: last ? new Date() : null } });
    if (last) await tell(prisma, row, "backup_failed", error);
    throw new Error(error);
  }
}

/** In the audit log, and from there to webhooks and to the administrators. */
async function tell(prisma: PrismaClient, row: Backup, action: "backup_failed" | "backup_incomplete", reason: string | null): Promise<void> {
  const event = await prisma.activityEvent.create({ data: { action, entityType: "backup", entityId: row.id, metadata: { reason } } });
  await Promise.all([queueWebhooks(prisma, event), queueEmails(prisma, event)]);
}

let probe = { at: 0, error: null as string | null };

/** Once a minute: is it time for one, and how are they? */
export async function lookAfterBackups(prisma: PrismaClient, now = new Date()): Promise<void> {
  const set = settings();
  await saveBackupPlan(prisma, planOf(set));
  for (const row of await tidyBackups(prisma)) await tell(prisma, row, "backup_failed", row.error);
  if (!set.settings && !set.problem) return;

  const { place, at } = set.settings ?? {};
  if (place && at !== undefined) {
    // Not of an empty installation: on a new server, that one would be the latest when somebody wants the real one back.
    if ((await isUsed(prisma)) && (await queueBackup(prisma, { unlessSince: lastTime(at, now) }))) log.info("backup due");
    if (now.getTime() - probe.at > PROBE_EVERY_MS) {
      const error = await place.ready().then(
        () => null,
        (e) => backupWords(e) ?? "The place for backups can't be used.",
      );
      probe = { at: now.getTime(), error };
    }
  }
  const { last, good } = await latestBackups(prisma);
  const problem = backupProblem({ problem: set.problem ?? probe.error, last, good }, now.getTime());
  // Before the first one there is nothing to say.
  if (!problem && !good) return;
  await recordCheck(prisma, "backup", async () => {
    if (problem) throw new CheckError(problem);
  });
}
