import { exportOf, written } from "../../../../utils/inventory/export";

/** An asset as our own format has it, to look at on its page. Downloading it goes through export/index.post.ts, which notes it. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "export");
  const x = await exportOf(user, { which: (a) => a.id.eq(asset.id), customerId: asset.customerId }, "json");
  return { json: (await Array.fromAsync(written(x))).join("") };
});
