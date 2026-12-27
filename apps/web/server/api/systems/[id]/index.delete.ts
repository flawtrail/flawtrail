// Systems with history are archived, never deleted: their findings and
// engagements keep pointing at them.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requirePermission(event, "systems.manage");
  const s = await prisma.system.findFirst({ where: { AND: [{ id }, systemScope(user)] }, include: { _count: { select: { findings: true, lockedFindings: true, engagements: true } } } });
  if (!s) notFound("That system");
  if (s._count.findings || s._count.lockedFindings || s._count.engagements) {
    await prisma.system.update({ where: { id }, data: { archived: true } });
    await recordActivity(event, { actor: user, action: "updated_system", entityType: "system", entityId: id, systemId: id, metadata: { key: s.key, archived: true } });
    return { archived: true };
  }
  await recordActivity(event, { actor: user, action: "deleted_system", entityType: "system", entityId: id, metadata: { key: s.key, name: s.name } });
  await prisma.system.delete({ where: { id } });
  return { deleted: true };
});
