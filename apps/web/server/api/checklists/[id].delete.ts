export default defineEventHandler(async (event) => {
  const id = param(event);
  const c = await prisma.engagementChecklist.findUnique({ where: { id } });
  if (!c) notFound("That checklist");
  const a = await requireEngagement(event, c.engagementId, "manage", "That checklist");
  await prisma.engagementChecklist.delete({ where: { id } });
  await recordActivity(event, { actor: a.user, action: "updated_checklist", entityType: "engagement", entityId: c.engagementId, engagementId: c.engagementId, metadata: { removed: c.name } });
  return { ok: true };
});
