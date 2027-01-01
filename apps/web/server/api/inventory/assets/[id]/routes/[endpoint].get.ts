import type { EndpointData } from "@flawtrail/core/inventory";
import { z } from "zod";
import { downloadSchema } from "../../../../../utils/inventory/schema-download";
import { routeHistory, routesShown, schemaDiff, schemaVersions } from "../../../../../utils/inventory/route-history";

const number = z.coerce.number().int().positive().max(2147483647);
const query = z.discriminatedUnion("part", [
  z.object({ part: z.enum(["sample", "openapi"]) }),
  z.object({ part: z.literal("schema"), version: number.optional() }),
  z.object({ part: z.literal("download"), version: number }),
  z.object({ part: z.enum(["history", "versions"]), before: number.optional() }),
  z.object({ part: z.literal("diff"), from: number, to: number, page: number.default(1) }),
]);

export default defineEventHandler(async (event) => {
  const q = queryValid(event, query);
  const { part } = q;
  const { user, asset } = await requireAsset(event, param(event), part === "sample" ? "originals" : "inside");
  if (user.kind !== "human" || user.tokenId || !(await routesShown(asset.customerId))) throw sayError(403, "role");
  const endpoint = db.InventoryEndpoint.where({ id: param(event, "endpoint") }).where(e => e.service.some({ assetId: asset.id }));
  const row = await endpoint.select("id", "method", "serviceId", "path", "host").first();
  if (!row?.method) throw sayError(404, "inventory.routeMissing");
  setHeader(event, "Cache-Control", "private, no-store");
  if (part === "history") return routeHistory(row.id, q.before);
  if (part === "versions") return schemaVersions(row.id, q.before);
  if (part === "openapi") return downloadSchema(event, user, asset, row);
  if (part === "download") return downloadSchema(event, user, asset, row, q.version);
  if (part === "diff") {
    const result = await schemaDiff(row.id, q.from, q.to, q.page, false);
    if (!result) throw sayError(404, "inventory.routeMissing");
    return result;
  }
  if (part === "schema") {
    const latest = q.version ?? ((await endpoint.select("data").first())?.data as EndpointData | undefined)?.schemaVersion;
    const revision = latest && await db.InventoryRouteRevision.where({ endpointId: row.id, version: latest }).select("observedAt", "operation").first();
    if (!revision || !revision.operation) throw sayError(404, "inventory.routeMissing");
    return { version: latest, at: revision.observedAt.toISOString(), text: JSON.stringify(revision.operation, null, 2) };
  }
  const data = (await endpoint.select("data").first())?.data as EndpointData | undefined;
  if (!data?.responseSample) throw sayError(404, "inventory.routeMissing");
  return { at: data.sampleAt, text: JSON.stringify(data.responseSample, null, 2) };
});
