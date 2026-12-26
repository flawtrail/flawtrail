// Whoever uploaded a piece of evidence takes it back before it is attached to
// anything: saving failed, and they blacked something out before they tried again.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const asset = await prisma.asset.findFirst({ where: { id: param(event), kind: "evidence", createdById: user.id }, select: { id: true, size: true } });
  if (!asset || !(await deleteUnusedEvidence(asset.id))) notFound("An upload of yours that nothing uses");
  await recordActivity(event, { actor: user, action: "deleted_upload", entityType: "asset", entityId: asset.id, metadata: { kind: "evidence", size: asset.size } });
  return { ok: true };
});
