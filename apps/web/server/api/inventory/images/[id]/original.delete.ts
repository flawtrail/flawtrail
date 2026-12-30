import { dropOriginal } from "@flawtrail/db/inventory";
import { requireImage } from "../../../../utils/inventory/images";

/** Deletes the original of a picture with something blacked out, for good. The copy stays. */
export default defineEventHandler(async (event) => {
  const { user, image, asset } = await requireImage(event, "originals");
  if (!inventoryMay(user).edit) throw sayError(403, "role");
  if (!image.redactedId) throw sayError(409, "inventory.image.noCopy");
  const { fileId, redactedId } = image;
  if (!(await dropOriginal({ id: image.id, fileId, redactedId }, asset, await byPerson(user)))) throw sayError(409, "inventory.image.changed");
  await recordActivity(event, { actor: user, action: "changed_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, original: "deleted" } });
  return { ok: true };
});
