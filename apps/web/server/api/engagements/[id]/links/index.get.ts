export default defineEventHandler(async (event) => {
  const id = param(event);
  const { org } = await requireLinks(event, id);
  const rows = await db.ReportLink.where((r) => r.version.some({ engagementId: id })).orderBy((r) => r.createdAt.desc()).with(LINK_FACTS).all();
  return { items: rows.map((l) => linkForTeam(l, org)), days: org.reportLinkDays };
});
