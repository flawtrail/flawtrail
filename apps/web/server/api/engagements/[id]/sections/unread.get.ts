// The sections that an agent changed and nobody has read since, for whoever delivers the report.
export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id, "full");
  const unread = await unreadSections(id);
  const sections = await db.ReportSection.where((r) => r.id.in([...unread.keys()])).orderBy((r) => r.order.asc()).select("id", "title").all();
  return { items: sections.map((s) => ({ ...s, change: unread.get(s.id)! })) };
});
