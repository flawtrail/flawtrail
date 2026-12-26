// Discussion on a finding. Internal threads are the team's; shared threads
// are where testers and system owners talk.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const rows = await prisma.commentThread.findMany({
    where: { findingId: id, ...(a.canSeeInternal ? {} : { visibility: "shared" }) },
    orderBy: { createdAt: "asc" },
    include: { createdBy: { select: { id: true, name: true, kind: true } }, comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, kind: true } } } } },
  });
  return { items: threadRows(rows, a.user.id, { internal: a.canSeeInternal }), canComment: a.canComment, canSeeInternal: a.canSeeInternal };
});
