// The pages of a theme's draft with a made-up report, as one picture.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  const { picture, pages, from, to } = await agentPreviewTheme(me, param(event), queryValid(event, agentThemePreviewQuery));
  setResponseHeaders(event, { "Content-Type": picture.mimeType, "Cache-Control": "private, no-store", "X-Pages": `${from}-${to}/${pages}` });
  return Buffer.from(picture.data, "base64");
});
