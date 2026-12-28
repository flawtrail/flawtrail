import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const { entry, user } = await changeableEntry(event, param(event));
  there(await db.LogEntry.where({ id: entry.id }).deleteFirst());
  // Enough to know that something is gone, and when it was about.
  await recordActivity(event, { actor: user, action: "deleted_log", entityType: "engagement", entityId: entry.engagementId, engagementId: entry.engagementId, metadata: { entries: 1, of: entry.who, startedAt: entry.startedAt.toISOString() } });
  return { ok: true };
});
