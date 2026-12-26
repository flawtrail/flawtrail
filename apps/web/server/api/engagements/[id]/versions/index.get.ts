export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id);
  const rows = await prisma.reportVersion.findMany({ where: { engagementId: id }, orderBy: { number: "desc" }, select: { number: true, kind: true, versionLabel: true, note: true, createdAt: true, pdfAssetId: true, createdBy: { select: { name: true } } } });
  return { items: rows.map((v) => ({ number: v.number, kind: v.kind, versionLabel: v.versionLabel, note: v.note, date: v.createdAt.toISOString(), pdfAssetId: v.pdfAssetId, author: v.createdBy?.name ?? "" })) };
});
