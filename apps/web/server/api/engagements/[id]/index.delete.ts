// Deleting an engagement is for mistakes: one that never released anything.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  if (!managesAll(a.user)) deny("Only a security lead can delete an engagement.");
  const released = await prisma.finding.count({ where: { engagementId: id, releasedAt: { not: null } } });
  if (released) throw createError({ statusCode: 409, statusMessage: "Findings from this engagement were released to system owners. Close or cancel it instead." });
  await recordActivity(event, { actor: a.user, action: "deleted_engagement", entityType: "engagement", entityId: id, metadata: { code: a.engagement.code, title: a.engagement.title } });
  const evidence = await prisma.evidence.findMany({ where: { finding: { engagementId: id } }, select: { assetId: true } });
  const pasted = await prisma.asset.findMany({ where: { engagementId: id }, select: { path: true } });
  const { count } = await prisma.engagement.deleteMany({ where: { id, findings: { none: { releasedAt: { not: null } } } } });
  if (!count) throw createError({ statusCode: 409, statusMessage: "A finding from this engagement was just released. Close or cancel the engagement instead." });
  await clearEvidenceFiles(evidence.map((e) => e.assetId), pasted.map((a) => a.path));
  return { ok: true };
});
