import { inventoryPolicy } from "@flawtrail/db/inventory";
import { imagesOf } from "../../../../utils/inventory/images";

/** The screenshots of an asset, and what can be done with them. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event));
  const [items, { images }] = await Promise.all([imagesOf(user, asset.id), inventoryPolicy(db, asset.customerId)]);
  return { items, rules: { formats: images.formats, maxMb: images.maxMb, share: images.share, check: images.shareRedactedOnly } };
});
