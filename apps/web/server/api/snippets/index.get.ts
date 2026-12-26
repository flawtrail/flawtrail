export default defineEventHandler(async (event) => {
  await requireLibraryRead(event);
  const rows = await prisma.snippet.findMany({ orderBy: { name: "asc" } });
  const authors = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const nameOf = new Map(authors.map((a) => [a.id, a.name]));
  return rows.map((r) => ({ ...r, author: r.createdById ? (nameOf.get(r.createdById) ?? "") : "", createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }));
});
