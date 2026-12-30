export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canEdit) deny("Only the engagement's testers can delete this finding.");
  if (a.finding.releasedAt) throw createError({ statusCode: 409, statusMessage: "This finding was released to the system owner. Mark it as a false positive instead." });
  const evidence = await db.Evidence.where({ findingId: id }).select("assetId").all();
  // Asked again while deleting: it may have been released a moment ago.
  const count = await db.Finding.where({ id, releasedAt: null }).deleteAndCount();
  if (!count) throw createError({ statusCode: 409, statusMessage: "This finding was just released or deleted by somebody else." });
  await clearEvidenceFiles(evidence.map((e) => e.assetId));
  await recordActivity(event, { actor: a.user, action: "deleted_finding", entityType: "finding", entityId: id, engagementId: a.finding.engagementId, metadata: { number: a.finding.number, title: a.finding.title, state: a.finding.state } });
  await tellInventory(a.engagement.engagement, [id], a.user.id);
  return { ok: true };
});
