import { listAssets } from "../../../utils/inventory/list";

export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const q = queryValid(event, listSchema);
  return listAssets(user, await requireInventoryOf(user, q.customer), q, { language: q.sort === "country" ? await languageOf(event) : undefined });
});
