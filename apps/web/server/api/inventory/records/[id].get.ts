/** What a source said about an asset, as it was kept: without passwords and keys, and not longer than the settings allow. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "originals");
  const record = await db.InventoryRecord.where({ id: param(event) }).where((r) => r.asset.some(inventoryScope(user))).select("id", "body", "format", "removed", "cut").first();
  if (!record) throw sayError(404, "missing.record");
  return record;
});
