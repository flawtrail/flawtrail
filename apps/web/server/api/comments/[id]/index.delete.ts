import { count, there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const c = await db.Comment.first({ id });
  if (!c) notFound("That comment");
  const t = await requireThread(event, c.threadId, "That comment");
  if (c.authorId !== t.user.id && !managesAll(t.user)) deny("You can only delete your own comments.");
  const left = await count(db.Comment.where({ threadId: c.threadId }));
  if (left <= 1) there(await db.CommentThread.where({ id: c.threadId }).deleteFirst());
  else there(await db.Comment.where({ id }).deleteFirst());
  await recordActivity(event, { actor: t.user, action: "deleted_comment", entityType: t.finding ? "finding" : "engagement", entityId: t.finding?.id ?? t.thread.engagementId, engagementId: t.thread.engagementId, findingId: t.finding?.id ?? null, metadata: { thread: t.thread.id } });
  return { ok: true, threadDeleted: left <= 1 };
});
