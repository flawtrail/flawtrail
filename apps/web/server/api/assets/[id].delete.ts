// Whoever uploaded a piece of evidence takes it back before it is attached to
// anything: saving failed, and they blacked something out before they tried again.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const asset = await db.Asset.where({ id: param(event), kind: "evidence", createdById: user.id }).select("id", "size").first();
  if (!asset || !(await deleteUnusedEvidence(asset.id))) notFound("That upload");
  await recordActivity(event, { actor: user, action: "deleted_upload", entityType: "asset", entityId: asset.id, metadata: { kind: "evidence", size: asset.size } });
  return { ok: true };
});
