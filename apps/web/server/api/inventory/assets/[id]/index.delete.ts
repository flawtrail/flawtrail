import { deleteAssets, lockInventory } from "@flawtrail/db/inventory";

/** For good, with its history, notes and screenshots. Findings that were linked to it stay. */
export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, asset } = await requireAsset(event, id, "manage");
  // Somebody merged it since. They didn't mean the one that it is part of now.
  if (asset.id !== id) throw sayError(409, "inventory.changedMeanwhile");
  await db.transaction(async (tx) => {
    await lockInventory(tx, asset.customerId);
    await deleteAssets(tx, [asset.id]);
  });
  await recordActivity(event, { actor: user, action: "deleted_asset", entityType: "inventory", entityId: null, metadata: { name: asset.key, type: asset.type } });
  return { ok: true };
});
