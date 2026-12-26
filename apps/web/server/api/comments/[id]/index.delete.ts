export default defineEventHandler(async (event) => {
  const id = param(event);
  const c = await prisma.comment.findUnique({ where: { id } });
  if (!c) notFound("That comment");
  const t = await requireThread(event, c.threadId, "That comment");
  if (c.authorId !== t.user.id && !managesAll(t.user)) deny("You can only delete your own comments.");
  const left = await prisma.comment.count({ where: { threadId: c.threadId } });
  if (left <= 1) await prisma.commentThread.delete({ where: { id: c.threadId } });
  else await prisma.comment.delete({ where: { id } });
  await recordActivity(event, { actor: t.user, action: "deleted_comment", entityType: t.finding ? "finding" : "engagement", entityId: t.finding?.id ?? t.thread.engagementId, engagementId: t.thread.engagementId, findingId: t.finding?.id ?? null, metadata: { thread: t.thread.id } });
  return { ok: true, threadDeleted: left <= 1 };
});
