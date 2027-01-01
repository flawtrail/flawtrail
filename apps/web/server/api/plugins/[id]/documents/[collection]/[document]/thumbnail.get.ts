export default defineEventHandler(async (event) => {
  const { row } = await openDocument(event);
  const preview = (await db.PluginDocument.select("preview").first({ id: row.id }))?.preview;
  return { preview: preview || "" };

});
