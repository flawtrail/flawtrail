import { z } from "zod";

const body = z.object({ systemIds: z.array(z.string().max(64)).max(50) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const { systemIds } = await readValid(event, body);
  const systems = await requireSystems(a.user, systemIds, a.engagement.customerId);
  const ids = systems.map((s) => s.id);
  await prisma.$transaction([
    prisma.engagementSystem.deleteMany({ where: { engagementId: id, systemId: { notIn: ids } } }),
    prisma.engagementSystem.createMany({ data: ids.map((systemId) => ({ engagementId: id, systemId })), skipDuplicates: true }),
  ]);
  await recordActivity(event, { actor: a.user, action: "updated_scope", entityType: "engagement", entityId: id, engagementId: id, metadata: { systems: systems.map((s) => s.key) } });
  return { ok: true };
});
