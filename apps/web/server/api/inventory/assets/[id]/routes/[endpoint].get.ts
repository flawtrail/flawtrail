import type { EndpointData } from "@flawtrail/core/inventory";
import { z } from "zod";
import { routeHistory, routesShown } from "../../../../../utils/inventory/route-history";

export default defineEventHandler(async (event) => {
  const { part, before, version } = queryValid(event, z.object({
    part: z.enum(["schema", "sample", "history"]),
    before: z.coerce.number().int().positive().max(2147483647).optional(),
    version: z.coerce.number().int().positive().max(2147483647).optional(),
  }));
  const { user, asset } = await requireAsset(event, param(event), part === "sample" ? "originals" : "inside");
  if (user.kind !== "human" || user.tokenId || !(await routesShown(asset.customerId))) throw sayError(403, "role");
  const endpoint = db.InventoryEndpoint.where({ id: param(event, "endpoint") }).where(e => e.service.some({ assetId: asset.id }));
  const row = await endpoint.select("id", "method").first();
  if (!row?.method) throw sayError(404, "inventory.routeMissing");
  setHeader(event, "Cache-Control", "private, no-store");
  if (part === "history") return routeHistory(row.id, before);
  if (part === "schema") {
    const latest = version ?? ((await endpoint.select("data").first())?.data as EndpointData | undefined)?.schemaVersion;
    const revision = latest && await db.InventoryRouteRevision.where({ endpointId: row.id, version: latest }).select("observedAt", "operation").first();
    if (!revision || !revision.operation) throw sayError(404, "inventory.routeMissing");
    return { at: revision.observedAt.toISOString(), text: JSON.stringify(revision.operation, null, 2) };
  }
  const data = (await endpoint.select("data").first())?.data as EndpointData | undefined;
  if (!data?.responseSample) throw sayError(404, "inventory.routeMissing");
  return { at: data.sampleAt, text: JSON.stringify(data.responseSample, null, 2) };
});
