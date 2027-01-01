export default defineEventHandler(async (event) => {
  const { row, config } = await openDocument(event);
  if (!config.history) throw sayError(404, "documents.history");
  return db.PluginDocumentRevision.where({ documentId: row.id }).select("id", "revision", "author", "title", "createdAt").orderBy((v) => v.revision.desc()).all();
});
