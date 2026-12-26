import { parseThemeTokens, themeAssetIds, type ThemeExport } from "@flawtrail/core";

// A self-contained theme file: tokens plus every logo, image and font inline.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const tokens = parseThemeTokens(t.draft);
  const assets = await prisma.asset.findMany({ where: { id: { in: themeAssetIds(tokens) } } });
  const file: ThemeExport = {
    format: "flawtrail-theme",
    formatVersion: 1,
    name: t.name,
    description: t.description,
    exportedAt: new Date().toISOString(),
    tokens,
    components: await themeComponents(tokens),
    assets: await Promise.all(assets.map(async (a) => ({ id: a.id, name: a.originalName, mime: a.mime, data: (await readAsset(a.path)).toString("base64") }))),
  };
  await recordActivity(event, { actor: user.id, action: "exported_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name } });
  setResponseHeaders(event, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${encodeURIComponent(t.name.replace(/[^\w\- ]+/g, "").trim() || "theme")}.flawtrail-theme.json"`,
  });
  return JSON.stringify(file, null, 2);
});
