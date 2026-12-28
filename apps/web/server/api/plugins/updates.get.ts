import { offers, updateFor } from "../../utils/plugins/catalog";

// The plugins that have a newer version, for the number beside Settings. Asks
// nobody: it goes by what the server found the last time it looked.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const rows = await db.Plugin.where((p) => p.versionId.isNotNull()).orderBy((p) => p.id.asc()).select("id").include("version", (p) => p.select("version", "sha256")).all();
  if (!rows.length) return [];
  const available = await offers(await orgSettings());
  return rows.flatMap((p) => {
    const update = updateFor({ id: p.id, ...p.version! }, available);
    return update ? [{ id: p.id, version: update.version }] : [];
  });
});
