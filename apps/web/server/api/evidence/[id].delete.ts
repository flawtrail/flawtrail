export default defineEventHandler(async (event) => {
  const id = param(event);
  const e = await prisma.evidence.findUnique({ where: { id } });
  if (!e) notFound("That evidence");
  const a = await requireFinding(event, e.findingId, "That evidence");
  if (e.retestId ? !a.canRetest : !a.canEdit) deny("Only the engagement's testers can remove evidence.");
  await prisma.evidence.delete({ where: { id } });
  await clearEvidenceFiles([e.assetId]);
  await recordActivity(event, { actor: a.user, action: "removed_evidence", entityType: "finding", entityId: e.findingId, engagementId: a.finding.engagementId, findingId: e.findingId, metadata: { number: a.finding.number, title: a.finding.title, kind: e.kind } });
  return { ok: true };
});
