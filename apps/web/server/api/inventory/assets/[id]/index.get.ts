import { assetDetail } from "../../../../utils/inventory/detail";

export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event));
  // One that was merged lives on in another.
  if (asset.mergedIntoId) {
    const into = await db.InventoryAsset.where({ id: asset.mergedIntoId }).where(inventoryScope(user)).select("id").first();
    if (into) return { mergedInto: into.id, asset: null };
  }
  return { mergedInto: null, asset: await assetDetail(user, asset) };
});
