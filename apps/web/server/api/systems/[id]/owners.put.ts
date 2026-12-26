import { z } from "zod";

// Owners decide on remediation and accept risk; technical contacts fix.
const body = z.object({ owners: ownersSchema });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requirePermission(event, "systems.manage");
  const s = await prisma.system.findFirst({ where: { AND: [{ id }, systemScope(user)] }, select: { id: true, key: true, customerId: true } });
  if (!s) notFound("That system");
  const { owners } = await readValid(event, body);
  const people = await validOwners(owners, s.customerId);
  const ids = owners.map((o) => o.userId);
  await prisma.$transaction([
    prisma.systemOwner.deleteMany({ where: { systemId: id, userId: { notIn: ids } } }),
    ...owners.map((o) => prisma.systemOwner.upsert({ where: { systemId_userId: { systemId: id, userId: o.userId } }, update: { role: o.role }, create: { systemId: id, userId: o.userId, role: o.role } })),
  ]);
  await recordActivity(event, { actor: user, action: "updated_owners", entityType: "system", entityId: id, systemId: id, metadata: { key: s.key, owners: people.map((p) => p.name) } });
  return { ok: true };
});
