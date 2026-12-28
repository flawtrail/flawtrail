// An internal comment, from now on for the owners too: written in the wrong place, or meant for later.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const c = await prisma.comment.findUnique({ where: { id } });
  if (!c) notFound("That comment");
  const t = await requireThread(event, c.threadId, "That comment");
  if (c.authorId !== t.user.id) deny("You can only share your own comments.");
  if (!t.canComment) deny("You can't comment here.");
  if (!t.finding) throw createError({ statusCode: 409, statusMessage: "Report comments can't be shared." });
  if (!t.finding.releasedAt) throw createError({ statusCode: 409, statusMessage: "You can share it when the finding is released to the system owner." });
  const thread = t.thread.visibility === "internal" ? await shareComment(c) : null;
  if (!thread) throw createError({ statusCode: 409, statusMessage: "This comment is already shared." });
  await recordActivity(event, { actor: t.user, action: "commented", entityType: "finding", entityId: t.finding.id, engagementId: t.thread.engagementId, findingId: t.finding.id, systemId: t.finding.systemId, metadata: { number: t.finding.number, title: t.finding.title, visibility: "shared", thread, comment: id, wasInternal: true } });
  return { thread };
});
