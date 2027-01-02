import { requireImage, sendImageFile } from "../../../../utils/inventory/images";

/** The picture before anything was blacked out, for those who may see that. It is written down that they opened it. */
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const { user, image, asset } = await requireImage(event, "originals");
  const file = await db.Asset.first({ id: image.fileId });
  if (!file) throw sayError(404, "missing.screenshot");
  if (image.redactedId) await recordActivity(event, { actor: user, action: "opened_asset_original", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key } });
  setResponseHeader(event, "Cache-Control", "private, no-store");
  return sendImageFile(event, user, asset, file, await readAsset(file.path), false);
});
