import { and } from "@flawtrail/db";

// Ends a link at once. It stays in the list, with how often it was used.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user } = await requireLinks(event, id);
  const link = await db.ReportLink.where((r) => and(r.id.eq(param(event, "link")), r.version.some({ engagementId: id }))).with(LINK_FACTS).first();
  if (!link) notFound("That link");
  const count = await db.ReportLink.where({ id: link.id, endedAt: null }).updateAndCount({ endedAt: new Date() });
  if (count) await recordActivity(event, { actor: user, action: "ended_report_link", entityType: "engagement", entityId: id, engagementId: id, metadata: aboutLink(link) });
  return { ok: true };
});
