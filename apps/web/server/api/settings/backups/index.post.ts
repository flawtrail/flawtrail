import { CHECK_STALE_MS } from "@flawtrail/core";
import { backupPlan, queueBackup } from "@flawtrail/db";

// "Back up now": asks the worker for one.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  const known = await backupPlan(prisma);
  if (known?.plan.problem) throw createError({ statusCode: 409, statusMessage: known.plan.problem });
  if (!known?.plan.place) throw createError({ statusCode: 409, statusMessage: "Backups aren't set up yet." });
  if (Date.now() - known.seenAt.getTime() >= CHECK_STALE_MS) throw createError({ statusCode: 409, statusMessage: "Backups are created by the worker, which isn't running." });
  const row = await queueBackup(prisma, { startedById: user.id });
  if (!row) throw createError({ statusCode: 409, statusMessage: "A backup is already running." });
  await recordActivity(event, { actor: user, action: "started_backup", entityType: "backup", entityId: row.id });
  return { id: row.id };
});
