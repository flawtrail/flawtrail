// Ends a link at once. It stays in the list, with how often it was used.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user } = await requireLinks(event, id);
  const link = await prisma.reportLink.findFirst({ where: { id: param(event, "link"), version: { engagementId: id } }, include: LINK_FACTS });
  if (!link) notFound("That link");
  const { count } = await prisma.reportLink.updateMany({ where: { id: link.id, endedAt: null }, data: { endedAt: new Date() } });
  if (count) await recordActivity(event, { actor: user, action: "ended_report_link", entityType: "engagement", entityId: id, engagementId: id, metadata: aboutLink(link) });
  return { ok: true };
});
