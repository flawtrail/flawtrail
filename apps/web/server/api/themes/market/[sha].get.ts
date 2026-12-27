// One theme that can be added, to draw a report with. Nothing of it is stored.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  const sha256 = param(event, "sha");
  const { theme } = await themeFile(sha256);
  // The address is the hash of the file, so the answer never changes.
  setResponseHeader(event, "Cache-Control", "private, max-age=604800, immutable");
  return themePreview(theme, sha256);
});
