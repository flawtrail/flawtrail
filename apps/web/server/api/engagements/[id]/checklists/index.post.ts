import { z } from "zod";

const body = z.object({ templateId: z.string().max(64) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { templateId } = await readValid(event, body);
  const t = await prisma.checklistTemplate.findFirst({ where: { id: templateId, archived: false } });
  if (!t) notFound("That checklist");
  const c = await prisma.engagementChecklist.create({
    data: { engagementId: id, templateId: t.id, name: t.name, items: { create: checklistItems(t.items).map((it, order) => ({ ...it, order })) } },
  });
  await recordActivity(event, { actor: a.user, action: "updated_checklist", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: t.name } });
  return { id: c.id };
});
