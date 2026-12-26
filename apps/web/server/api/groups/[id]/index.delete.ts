// Its systems and findings stay; the people in it lose what they had through it.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const g = await prisma.group.findUnique({ where: { id: param(event) }, include: { members: { select: { user: { select: { name: true } } } }, systems: { select: { system: { select: { key: true } } } } } });
  if (!g) notFound("That group");
  await assertGroupWithinReach(actor, g.id);
  await prisma.group.delete({ where: { id: g.id } });
  await recordActivity(event, { actor, action: "deleted_group", entityType: "group", entityId: g.id, metadata: { name: g.name, people: partyNames(g.members.map((m) => m.user)), systems: g.systems.map((s) => s.system.key).join(", ") } });
  return { ok: true };
});
