export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const row = await prisma.findingTemplate.findUnique({ where: { id: param(event) }, include: { _count: { select: { findings: { where: { engagement: wall(user) } } } } } });
  if (!row) notFound("That template");
  return templateDetail(row, row._count.findings);
});
