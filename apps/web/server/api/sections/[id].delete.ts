export default defineEventHandler(async (event) => {
  const { section: s, user } = await requireSection(event, "write");
  await collabRooms.flush(`report:${s.engagementId}`);
  await prisma.$transaction([prisma.commentThread.deleteMany({ where: { engagementId: s.engagementId, findingId: null, field: s.id } }), prisma.reportSection.delete({ where: { id: s.id } })]);
  await recordActivity(event, { actor: user, action: "edited_report", entityType: "engagement", entityId: s.engagementId, engagementId: s.engagementId, metadata: { removed: s.title } });
  return { ok: true };
});
