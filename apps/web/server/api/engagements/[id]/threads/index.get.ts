// Report comments: threads on report sections (field = section id).
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const rows = await prisma.commentThread.findMany({
    where: { engagementId: id, findingId: null },
    orderBy: { createdAt: "asc" },
    include: { createdBy: { select: { id: true, name: true, kind: true } }, comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, kind: true } } } } },
  });
  return { items: threadRows(rows, a.user.id, { internal: true }), canComment: can(a.user, "comments.write") };
});
