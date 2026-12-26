export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const role = await prisma.role.findUnique({ where: { id: param(event) }, include: { _count: { select: { users: true } } } });
  if (!role) notFound("That role");
  if (role.builtIn) throw createError({ statusCode: 409, statusMessage: "Built-in roles can't be deleted." });
  if (role._count.users) throw createError({ statusCode: 409, statusMessage: "Move everyone to another role first." });
  await prisma.role.delete({ where: { id: role.id } });
  await recordActivity(event, { actor, action: "deleted_role", entityType: "role", entityId: role.id, metadata: { name: role.name } });
  return { ok: true };
});
