export default defineEventHandler(async (event) => {
  const id = param(event);
  const { org } = await requireLinks(event, id);
  const rows = await prisma.reportLink.findMany({ where: { version: { engagementId: id } }, orderBy: { createdAt: "desc" }, include: LINK_FACTS });
  return { items: rows.map((l) => linkForTeam(l, org)), days: org.reportLinkDays };
});
