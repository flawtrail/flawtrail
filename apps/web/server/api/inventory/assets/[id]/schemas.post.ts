import { saveApiDocument } from "../../../../utils/inventory/api-documents";
import { routesShown } from "../../../../utils/inventory/route-history";
import { apiUpload } from "../../../../utils/agent-inventory-schemas";

export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  if (user.kind !== "human" || user.tokenId || !(await routesShown(asset.customerId))) throw sayError(403, "role");
  const { audit, ...result } = await saveApiDocument(event, user, asset, await readValid(event, apiUpload));
  if (audit) await recordActivity(event, audit);
  return result;
});
