import { z } from "zod";
import { each } from "@flawtrail/db";

const body = z.object({ templateId: z.string().max(64) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { templateId } = await readValid(event, body);
  const t = await db.ChecklistTemplate.first({ id: templateId, archived: false });
  if (!t) notFound("That checklist");
  const c = await db.EngagementChecklist.create({ engagementId: id, templateId: t.id, name: t.name, items: each(checklistItems(t.items).map((it, order) => ({ ...it, order }))) });
  await recordActivity(event, { actor: a.user, action: "updated_checklist", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: t.name } });
  return { id: c.id };
});
