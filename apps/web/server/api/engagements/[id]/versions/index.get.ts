export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id);
  const rows = await db.ReportVersion.where({ engagementId: id }).orderBy((r) => r.number.desc()).select("number", "kind", "versionLabel", "note", "createdAt", "pdfAssetId").include("createdBy", (u) => u.select("name")).all();
  return { items: rows.map((v) => ({ number: v.number, kind: v.kind, versionLabel: v.versionLabel, note: v.note, date: v.createdAt.toISOString(), pdfAssetId: v.pdfAssetId, author: v.createdBy?.name ?? "" })) };
});
