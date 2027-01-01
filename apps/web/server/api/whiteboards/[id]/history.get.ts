export default defineEventHandler(async (event) => {
  const { row } = await openBoard(event);
  return db.PluginDocumentRevision.where({ documentId: row.id }).select("id", "revision", "author", "title", "createdAt").orderBy((v) => v.revision.desc()).all();
});
