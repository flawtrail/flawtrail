import { assetDetail } from "../../../../utils/inventory/detail";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, asset } = await requireAsset(event, id);
  // One that was merged lives on in another: its page is the one of that.
  if (asset.id !== id) return { mergedInto: asset.id, asset: null };
  return { mergedInto: null, asset: await assetDetail(user, asset) };
});
