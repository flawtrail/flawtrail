import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const t = await requireThread(event, param(event));
  if (t.thread.createdById !== t.user.id && !managesAll(t.user)) deny("Only the person who started the thread can delete it.");
  there(await db.CommentThread.where({ id: t.thread.id }).deleteFirst());
  await recordActivity(event, { actor: t.user, action: "deleted_comment", entityType: t.finding ? "finding" : "engagement", entityId: t.finding?.id ?? t.thread.engagementId, engagementId: t.thread.engagementId, findingId: t.finding?.id ?? null, metadata: { thread: t.thread.id } });
  return { ok: true };
});
