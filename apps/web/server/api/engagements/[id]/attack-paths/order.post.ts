import { z } from "zod";

const body = z.object({ ids: z.array(z.string().max(64)).max(MAX_PATHS) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { ids } = await readValid(event, body);
  const existing = await prisma.attackPath.findMany({ where: { engagementId: id }, select: { id: true } });
  if (!sameSet(existing.map((p) => p.id), ids)) throw createError({ statusCode: 409, statusMessage: "The attack paths changed meanwhile. Reload and try again." });
  await prisma.$transaction(ids.map((pathId, order) => prisma.attackPath.update({ where: { id: pathId }, data: { order } })));
  await recordActivity(event, { actor: a.user, action: "changed_attack_paths", entityType: "engagement", entityId: id, engagementId: id, metadata: { reordered: true } });
  return { ok: true };
});
