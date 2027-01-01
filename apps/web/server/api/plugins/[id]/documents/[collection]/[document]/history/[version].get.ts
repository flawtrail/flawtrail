export default defineEventHandler(async (event) => {
  const { row, config } = await openDocument(event);
  if (!config.history) throw sayError(404, "documents.history");
  const old = await db.PluginDocumentRevision.where({ documentId: row.id }).select("content", "title").first({ id: param(event, "version") });
  if (!old) throw sayError(404, "documents.history");
  return old;
});
