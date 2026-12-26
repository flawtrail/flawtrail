import { z } from "zod";

const body = z.object({ ids: z.array(z.string().max(64)).max(60) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { ids } = await readValid(event, body);
  const existing = await prisma.reportSection.findMany({ where: { engagementId: id }, select: { id: true } });
  if (existing.length !== ids.length || !existing.every((s) => ids.includes(s.id))) throw createError({ statusCode: 409, statusMessage: "The sections changed meanwhile. Reload and try again." });
  await prisma.$transaction(ids.map((sid, i) => prisma.reportSection.update({ where: { id: sid }, data: { order: i } })));
  await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { reordered: true } });
  return { ok: true };
});
