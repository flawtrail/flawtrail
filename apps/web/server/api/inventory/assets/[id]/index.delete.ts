import { deleteAssets, lockInventory } from "@flawtrail/db/inventory";

/** For good, with its history, notes and screenshots. Findings that were linked to it stay. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "manage");
  await db.transaction(async (tx) => {
    await lockInventory(tx, asset.customerId);
    await deleteAssets(tx, [asset.id]);
  });
  await recordActivity(event, { actor: user, action: "deleted_asset", entityType: "inventory", entityId: null, metadata: { name: asset.key, type: asset.type } });
  return { ok: true };
});
