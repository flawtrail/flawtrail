import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const { section: s, user } = await requireSection(event, "write");
  await collabRooms.flush(`report:${s.engagementId}`);
  await db.transaction(async (tx) => {
    await tx.CommentThread.where({ engagementId: s.engagementId, findingId: null, field: s.id }).deleteAndCount();
    there(await tx.ReportSection.where({ id: s.id }).deleteFirst());
  });
  await recordActivity(event, { actor: user, action: "edited_report", entityType: "engagement", entityId: s.engagementId, engagementId: s.engagementId, metadata: { removed: s.title } });
  return { ok: true };
});
