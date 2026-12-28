export default defineEventHandler(async (event) => {
  await requireLibraryRead(event);
  const rows = await db.Snippet.orderBy((s) => s.name.asc()).all();
  const authors = await db.User.where((u) => u.id.in(rows.map((r) => r.createdById).filter((x): x is string => !!x))).select("id", "name").all();
  const nameOf = new Map(authors.map((a) => [a.id, a.name]));
  return rows.map((r) => ({ ...r, author: r.createdById ? (nameOf.get(r.createdById) ?? "") : "", createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }));
});
