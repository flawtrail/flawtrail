export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { steps, ...path } = await readValid(event, attackPathInput);
  const rows = await stepRows(id, steps);
  const last = await prisma.attackPath.aggregate({ where: { engagementId: id }, _count: true, _max: { order: true } });
  if (last._count >= MAX_PATHS) throw createError({ statusCode: 409, statusMessage: `An engagement can have at most ${MAX_PATHS} attack paths.` });
  const created = await prisma.attackPath.create({ data: { ...path, engagementId: id, order: (last._max.order ?? -1) + 1, createdById: a.user.id, steps: { create: rows } } });
  await recordActivity(event, { actor: a.user, action: "changed_attack_paths", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: path.title, steps: rows.length } });
  return { id: created.id };
});
