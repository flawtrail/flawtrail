// The content of one of a theme's pictures or fonts.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  const { bytes, mime, name } = await agentThemeAsset(me, param(event), param(event, "asset"));
  setResponseHeaders(event, {
    "Content-Type": mime,
    "Content-Length": String(bytes.length),
    "Cache-Control": "private, no-cache",
    // A drawing opened in a browser must not do anything there.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "Content-Disposition": contentDisposition(name, "attachment"),
  });
  return bytes;
});
