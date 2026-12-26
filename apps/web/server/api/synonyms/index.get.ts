export default defineEventHandler(async (event) => {
  await requireLibraryRead(event);
  return prisma.synonymGroup.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, terms: true } });
});
