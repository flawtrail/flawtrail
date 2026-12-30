import { inventoryPolicy, setRedacted } from "@flawtrail/db/inventory";
import { assertImage, readPicture, requireImage } from "../../../../utils/inventory/images";

/**
 * A copy with parts blacked out (multipart: file, and copy, the one it was made from). From now on everybody sees this one,
 * and the original is for those who may see originals.
 */
export default defineEventHandler(async (event) => {
  const { user, image, asset } = await requireImage(event, "edit");
  const { file, fields } = await readPicture(event, user);
  // Somebody else hid something in the meantime, and this one would bring it back.
  if ((fields.copy ?? "") !== (image.redactedId ?? "")) throw sayError(409, "inventory.image.changed");
  assertImage(file, { ...(await inventoryPolicy(db, asset.customerId)).images, formats: ["png", "jpeg", "webp"], maxMb: 25 });
  const { id } = await storeAsset(file, { kind: "inventory", originalName: "", userId: user.id });
  if (!(await setRedacted(image, asset, id, await byPerson(user)))) throw sayError(409, "inventory.image.changed");
  await recordActivity(event, { actor: user, action: "changed_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, redacted: true } });
  return { ok: true };
});
