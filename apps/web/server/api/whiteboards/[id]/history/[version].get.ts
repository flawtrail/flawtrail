export default defineEventHandler(async (event) => {
  const { row } = await openBoard(event);
  const old = await db.PluginDocumentRevision.where({ documentId: row.id }).select("content", "title").first({ id: param(event, "version") });
  if (!old) throw sayError(404, "boards.history");
  return old;
});
