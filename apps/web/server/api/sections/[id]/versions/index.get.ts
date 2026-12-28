// What a section said before, the newest first.
export default defineEventHandler(async (event) => {
  const { section, canWrite } = await requireSection(event);
  const rows = await prisma.reportSectionVersion.findMany({ where: { sectionId: section.id }, orderBy: { number: "desc" }, take: 200, omit: { content: true } });
  const name = await namesOf(rows.map((r) => r.createdById));
  return { items: rows.map((r) => ({ number: r.number, kind: r.kind, date: r.createdAt.toISOString(), author: name.get(r.createdById ?? "") ?? "", via: r.via })), canRestore: canWrite };
});
