// Backups: what the worker says about them, for the pages that show it. How one
// is made is in packages/db/src/backup.

/** What the worker is set up to do. It has the settings, the web app only sees this. Never a secret. */
export interface BackupPlan {
  /** null when backups aren't set up. */
  place: { kind: "folder" | "bucket"; label: string } | null;
  /** What is wrong with the settings, or null. */
  problem: string | null;
  /** The time of day on the server, "02:00", and its time zone. */
  time: string;
  zone: string;
  /** How many days and weeks are kept. In a bucket its own rules do that. */
  days: number;
  weeks: number;
  /** Uploads are in a bucket, so they aren't copied. */
  uploadsElsewhere: boolean;
  /** That bucket is also the one for backups: whatever happens to it happens to both. */
  sameBucket: boolean;
}

/** queued · running · done · failed */
export type BackupStatus = "queued" | "running" | "done" | "failed";

/** Longer than from one night to the next, with time for a slow one. */
export const BACKUP_LATE_MS = 36 * 3_600_000;

export const missingWords = (n: number) => `The last backup isn't complete: ${n === 1 ? "1 uploaded file" : `${n} uploaded files`} couldn't be read on this server.`;

/** What is wrong with the backups, in one sentence, or null. `last` is the latest that ended, `good` the latest that worked. */
export function backupProblem(o: { problem: string | null; last: { status: string; error: string | null; missing: number } | null; good: { finishedAt: Date | null } | null }, now = Date.now()): string | null {
  if (o.problem) return o.problem;
  if (o.last?.status === "failed") return `The last backup failed. ${o.last.error ?? ""}`.trim();
  if (o.last?.missing) return missingWords(o.last.missing);
  if (o.last?.error) return o.last.error;
  if (o.good?.finishedAt && now - o.good.finishedAt.getTime() > BACKUP_LATE_MS) return "No backup was made in the last day and a half.";
  return null;
}
