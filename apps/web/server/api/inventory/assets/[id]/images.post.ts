import { imageAbout, jsonIn, readPicture, takeImage } from "../../../../utils/inventory/images";

/** Adds a screenshot (multipart: file, and about, which is JSON). */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  const { file, name, fields } = await readPicture(event, user);
  const about = imageAbout.safeParse(jsonIn(fields.about));
  if (!about.success) throw sayError(400, "inventory.image.about");
  const added = await takeImage(asset, { file, name, ...about.data }, await byPerson(user), user.id);
  if (!added.already) await recordActivity(event, { actor: user, action: "added_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key } });
  return added;
});
