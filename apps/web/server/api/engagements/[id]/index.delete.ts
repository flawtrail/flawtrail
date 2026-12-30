import { and, count } from "@flawtrail/db";
import { doubtEngagement } from "@flawtrail/db/inventory";

// Deleting an engagement is for mistakes: one that never released anything.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  if (!managesAll(a.user)) deny("Only a security lead can delete an engagement.");
  const released = await count(db.Finding.where((f) => and(f.engagementId.eq(id), f.releasedAt.isNotNull())));
  if (released) throw createError({ statusCode: 409, statusMessage: "Findings from this engagement were released to system owners. Close or cancel it instead." });
  await recordActivity(event, { actor: a.user, action: "deleted_engagement", entityType: "engagement", entityId: id, metadata: { code: a.engagement.code, title: a.engagement.title } });
  const evidence = await db.Evidence.where((e) => e.finding.some({ engagementId: id })).select("assetId").all();
  const pasted = await db.Asset.where({ engagementId: id }).select("path").all();
  const asked = await db.TestRequest.where({ engagementId: id }).select("id").first();
  const deleted = await db.Engagement.where((e) => and(e.id.eq(id), e.findings.none((f) => f.releasedAt.isNotNull()))).deleteAndCount();
  if (!deleted) throw createError({ statusCode: 409, statusMessage: "A finding from this engagement was just released. Close or cancel the engagement instead." });
  // Whoever asked for this test still waits for one.
  if (asked) await db.TestRequest.where({ id: asked.id, state: "planned", engagementId: null }).updateAndCount({ state: "waiting", decidedById: null, decidedAt: null });
  await clearEvidenceFiles(evidence.map((e) => e.assetId), pasted.map((a) => a.path));
  await doubtEngagement(db, id);
  return { ok: true };
});
