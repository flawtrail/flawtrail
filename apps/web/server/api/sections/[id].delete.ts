export default defineEventHandler(async (event) => {
  const id = param(event);
  const s = await prisma.reportSection.findUnique({ where: { id }, select: { engagementId: true, title: true } });
  if (!s) notFound("That section");
  const a = await requireEngagement(event, s.engagementId, "write", "That section");
  await collabRooms.flush(`report:${s.engagementId}`);
  await prisma.$transaction([prisma.commentThread.deleteMany({ where: { engagementId: s.engagementId, findingId: null, field: id } }), prisma.reportSection.delete({ where: { id } })]);
  await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: s.engagementId, engagementId: s.engagementId, metadata: { removed: s.title } });
  return { ok: true };
});
