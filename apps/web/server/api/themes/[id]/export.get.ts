// A self-contained theme file: tokens plus every logo, image and font inline.
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const file = await themeExportOf(t);
  await recordActivity(event, { actor: user.id, action: "exported_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name } });
  setResponseHeaders(event, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${encodeURIComponent(t.name.replace(/[^\w\- ]+/g, "").trim() || "theme")}.flawtrail-theme.json"`,
  });
  return JSON.stringify(file, null, 2);
});
