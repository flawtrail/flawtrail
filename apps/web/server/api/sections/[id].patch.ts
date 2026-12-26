import { z } from "zod";

const body = z.object({ title: z.string().trim().min(1).max(200) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const s = await prisma.reportSection.findUnique({ where: { id }, select: { engagementId: true, title: true } });
  if (!s) notFound("That section");
  const a = await requireEngagement(event, s.engagementId, "write", "That section");
  const b = await readValid(event, body);
  await prisma.reportSection.update({ where: { id }, data: { title: b.title } });
  await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: s.engagementId, engagementId: s.engagementId, metadata: { renamed: { from: s.title, to: b.title } } });
  return { ok: true };
});
