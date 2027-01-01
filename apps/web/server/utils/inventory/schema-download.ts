import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { sql, type Row } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { exportLimit } from "./export";

type Route = Pick<Row<"InventoryEndpoint">, "id" | "host" | "path" | "method" | "serviceId">;

// Use the service/host/path/method index and the revision key. Keep only a small batch in
// memory and let the browser apply backpressure. Route history and samples stay out of this file.
async function* apiFile(route: Route, assetId: string, title: string) {
  const info = { title, version: "inventory", description: "Collected OpenAPI operations for this service and host. Only observed routes with a saved schema are included. References are not resolved." };
  yield '{"openapi":"3.1.0","info":' + JSON.stringify(info) + ',"paths":{';
  let path = "", method = "";
  for (;;) {
    const batch = await db.rows(sql`
      SELECT e.path, e.method, r.operation::text AS operation
      FROM "InventoryEndpoint" e
      JOIN "InventoryService" s ON s.id = e."serviceId" AND s."assetId" = ${assetId}
      JOIN "InventoryRouteRevision" r ON r."endpointId" = e.id AND r.version = (e.data->>'schemaVersion')::int
      WHERE e."serviceId" = ${route.serviceId} AND e.host = ${route.host} AND e.method <> ''
        AND e.data->>'routeState' = 'observed' AND r.operation IS NOT NULL
        AND (e.path, e.method) > (${path}, ${method})
      ORDER BY e.path, e.method LIMIT 32`, { path: "text", method: "text", operation: "text" });
    for (const row of batch) {
      if (path !== row.path) yield (path ? "}," : "") + JSON.stringify(row.path) + ":{";
      else yield ",";
      path = row.path;
      method = row.method;
      // CONNECT has no standard operation key in OpenAPI 3.1.
      yield JSON.stringify(method === "CONNECT" ? "x-connect" : method.toLowerCase()) + ":" + row.operation;
    }
    if (batch.length < 32) break;
  }
  yield path ? "}}}" : "}}";
}

export async function downloadSchema(event: H3Event, user: SessionUser, asset: Row<"InventoryAsset">, route: Route, version?: number) {
  askedForByPerson(event);
  if (!inventoryMay(user).export) throw sayError(403, "role");
  await exportLimit(event, user);
  const title = route.host || asset.key;
  const stem = title.replace(/[^a-z0-9.-]+/gi, "-").slice(0, 80);
  const revision = version ? await db.InventoryRouteRevision.where({ endpointId: route.id, version }).select("operation").first() : null;
  if (version && !revision?.operation) throw sayError(404, "inventory.routeMissing");
  const operation = route.path.replace(/[^a-z0-9.-]+/gi, "-").slice(1, 70) || "root";
  const suffix = version ? route.method + "-" + operation + "-v" + version : "openapi";
  setResponseHeaders(event, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": contentDisposition(stem + "-" + suffix + ".json") });
  await recordActivity(event, {
    actor: user, action: "exported_asset", entityType: "inventory", entityId: asset.id,
    metadata: { name: asset.key, format: "openapi", serviceId: route.serviceId, host: route.host, ...(version && { endpointId: route.id, version }) },
  });
  if (revision) return Buffer.from(JSON.stringify(revision.operation, null, 2) + "\n");
  try {
    await pipeline(Readable.from(apiFile(route, asset.id, title)), event.node.res);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") throw e;
  }
}
