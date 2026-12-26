export default defineEventHandler(async (event) => {
  const id = param(event);
  const { path, user } = await requireAttackPath(event, id);
  await prisma.attackPath.delete({ where: { id } });
  await recordActivity(event, { actor: user, action: "changed_attack_paths", entityType: "engagement", entityId: path.engagementId, engagementId: path.engagementId, metadata: { deleted: path.title } });
  return { ok: true };
});
