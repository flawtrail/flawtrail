import { CHECK_STALE_MS } from "@flawtrail/core";
import { backupPlan, commandLine } from "@flawtrail/db";

const LATEST = 20;

// What the worker is set up to do, and how the latest backups went. Making one
// is the worker's work, restoring one only happens on the server itself.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const [known, rows, good, { emailEnabled }] = await Promise.all([
    backupPlan(db),
    db.Backup.orderBy((b) => b.createdAt.desc()).limit(LATEST).all(),
    db.Backup.where({ status: "done" }).orderBy((b) => b.finishedAt.desc()).select("finishedAt").first(),
    orgSettings(),
  ]);
  const people = new Map((await db.User.where((u) => u.id.in(rows.flatMap((r) => r.startedById ?? []))).select("id", "name").all()).map((p) => [p.id, p.name]));
  return {
    plan: known?.plan ?? null,
    workerRuns: !!known && Date.now() - known.seenAt.getTime() < CHECK_STALE_MS,
    emailOn: emailEnabled,
    lastGood: good?.finishedAt?.toISOString() ?? null,
    busy: rows.some((r) => r.status === "queued" || r.status === "running"),
    latest: rows.map((r) => ({
      id: r.id,
      status: r.status,
      path: r.path,
      bytes: Number(r.bytes),
      files: r.files,
      newFiles: r.newFiles,
      missing: r.missing,
      error: r.error,
      startedBy: r.startedById ? (people.get(r.startedById) ?? "Deleted user") : null,
      at: (r.finishedAt ?? r.createdAt).toISOString(),
    })),
    commands: { check: commandLine("backup:check"), restore: commandLine("backup:restore") },
  };
});
