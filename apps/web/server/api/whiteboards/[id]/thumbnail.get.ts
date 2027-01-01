export default defineEventHandler(async (event) => {
  const { row } = await openBoard(event);
  const preview = (await db.PluginDocument.select("preview").first({ id: row.id }))?.preview;
  if (!preview) return sendNoContent(event);
  const [prefix, data] = preview.split(",");
  setHeader(event, "Content-Type", prefix!.slice(5, -7));
  setHeader(event, "X-Content-Type-Options", "nosniff");
  return send(event, Buffer.from(data!, "base64"));
});
