export default defineEventHandler(async (event) => {
  const id = param(event);
  const e = await prisma.evidence.findUnique({ where: { id }, include: { asset: { select: { originalName: true } } } });
  if (!e) notFound("That evidence");
  const a = await requireFinding(event, e.findingId, "That evidence");
  if (e.retestId ? !a.canRetest : !a.canEdit) deny("Only the engagement's testers can remove evidence.");
  await prisma.evidence.delete({ where: { id } });
  await clearEvidenceFiles([e.assetId]);
  await recordActivity(event, { actor: a.user, ...evidenceRemoved(a.finding, e) });
  return { ok: true };
});
