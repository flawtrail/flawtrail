import { logChange, removeImageFiles } from "@flawtrail/db/inventory";
import { requireImage } from "../../../utils/inventory/images";

/** For good, with its original. Copies on findings stay: they belong to the finding. */
export default defineEventHandler(async (event) => {
  const { user, image, asset } = await requireImage(event, "edit");
  const by = await byPerson(user);
  await db.transaction(async (tx) => {
    if (await tx.InventoryImage.where({ id: image.id }).deleteAndCount()) await logChange(tx, asset, by, "image", "deleted", image.caption || null, null);
  });
  await removeImageFiles([image.fileId, image.redactedId]).catch((e) => console.error("[files] files of a deleted screenshot could not be deleted", e));
  await recordActivity(event, { actor: user, action: "deleted_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key } });
  return { ok: true };
});
