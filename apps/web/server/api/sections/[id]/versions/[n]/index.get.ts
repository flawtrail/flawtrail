export default defineEventHandler(async (event) => {
  const { section } = await requireSection(event);
  const v = await prisma.reportSectionVersion.findUnique({ where: { sectionId_number: { sectionId: section.id, number: Number(param(event, "n")) } } });
  if (!v) throw sayError(404, "missing.version");
  return { number: v.number, kind: v.kind, date: v.createdAt.toISOString(), snapshot: { title: v.title, content: v.content } };
});
