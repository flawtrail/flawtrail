import { typePolicy, type EndpointData } from "@flawtrail/core/inventory";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import { z } from "zod";

// An attachment is fetched only on request. Agent tools and bulk exports have no access.
export default defineEventHandler(async (event) => {
  const { part } = queryValid(event, z.object({ part: z.enum(["schema", "sample"]) }));
  const { user, asset } = await requireAsset(event, param(event), part === "sample" ? "originals" : "inside");
  if (user.kind !== "human" || user.tokenId) throw sayError(403, "role");
  const policy = await inventoryPolicy(db, asset.customerId);
  if (!typePolicy(policy, "service").shown || !typePolicy(policy, "endpoint").shown) throw sayError(403, "role");
  const row = await db.InventoryEndpoint.where({ id: param(event, "endpoint") }).where(e => e.service.some({ assetId: asset.id })).select("data", "method").first();
  const data = row?.data as EndpointData | undefined;
  const value = part === "schema" ? data?.openapi : data?.responseSample;
  if (!row?.method || !value) throw sayError(404, "inventory.routeMissing");
  setHeader(event, "Cache-Control", "private, no-store");
  return { at: part === "schema" ? data?.schemaAt : data?.sampleAt, text: JSON.stringify(value, null, 2) };
});
