export default defineEventHandler(async (event) => {
  await requireLibraryRead(event);
  return db.SynonymGroup.orderBy((s) => s.createdAt.asc()).select("id", "terms").all();
});
