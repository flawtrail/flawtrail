import { catalogInUse, currentCatalog } from "../../../utils/plugins/catalog";

// Report themes → Browse: those that come with Flawtrail, and what other
// organisations share on the signed list.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  const [config, row, catalog, themes, upload] = await Promise.all([
    catalogInUse(),
    prisma.pluginCatalog.findUnique({ where: { id: "catalog" }, select: { fetchedAt: true, error: true } }),
    currentCatalog(),
    themeOffers(),
    uploadAddress(),
  ]);
  return { on: !!config, name: catalog?.name ?? "", fetchedAt: row?.fetchedAt?.toISOString() ?? null, error: config ? (row?.error ?? "") : "", upload, themes };
});
