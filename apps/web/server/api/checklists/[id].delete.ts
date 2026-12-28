import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const c = await db.EngagementChecklist.first({ id });
  if (!c) notFound("That checklist");
  const a = await requireEngagement(event, c.engagementId, "manage", "That checklist");
  there(await db.EngagementChecklist.where({ id }).deleteFirst());
  await recordActivity(event, { actor: a.user, action: "updated_checklist", entityType: "engagement", entityId: c.engagementId, engagementId: c.engagementId, metadata: { removed: c.name } });
  return { ok: true };
});
