import { catalogInUse, currentCatalog } from "../../../utils/plugins/catalog";

// Report themes → Browse: those that come with Flawtrail, and what other
// organisations share on the signed list.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  const [config, row, catalog, themes, upload] = await Promise.all([
    catalogInUse(),
    db.PluginCatalog.where({ id: "catalog" }).select("fetchedAt", "error").first(),
    currentCatalog(),
    themeOffers(),
    uploadAddress(),
  ]);
  return { on: !!config, name: catalog?.name ?? "", fetchedAt: row?.fetchedAt?.toISOString() ?? null, error: config ? (row?.error ?? "") : "", upload, themes };
});
