// The sections that an agent changed and nobody has read since, for whoever delivers the report.
export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id, "full");
  const unread = await unreadSections(id);
  const sections = await prisma.reportSection.findMany({ where: { id: { in: [...unread.keys()] } }, orderBy: { order: "asc" }, select: { id: true, title: true } });
  return { items: sections.map((s) => ({ ...s, change: unread.get(s.id)! })) };
});
