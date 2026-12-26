import { catalogConfig, currentCatalog } from "../../../utils/plugins/catalog";

// Report themes → Browse: what other organisations share, from the signed list.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  const config = catalogConfig();
  const [row, catalog, themes] = await Promise.all([prisma.pluginCatalog.findUnique({ where: { id: "catalog" }, select: { fetchedAt: true, error: true } }), currentCatalog(), themeOffers()]);
  return { configured: !!config, name: catalog?.name ?? "", fetchedAt: row?.fetchedAt?.toISOString() ?? null, error: config ? (row?.error ?? "") : "", upload: uploadAddress(), themes };
});
