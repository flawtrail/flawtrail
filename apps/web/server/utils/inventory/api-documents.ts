import { everything, json, sql, type Row } from "@flawtrail/db";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { z } from "zod";
import type { SessionUser } from "../auth";
import type { apiComparison, apiUpload } from "../agent-inventory-schemas";
import { exportLimit } from "./export";
import { compareApis, inspectOpenApi, type ApiManifest } from "./openapi";

type Asset = Row<"InventoryAsset">;
const missing = () => sayError(404, "inventory.apiMissing");

// Only service and host identities are needed to choose an API. Never join the document body here.
export async function apiDocuments(assetId: string) {
  const rows = await db.InventoryApi.where(a => a.service.some({ assetId }))
    .orderBy(a => a.host.asc()).select("id", "serviceId", "host").include("service", s => s.select("port", "transport")).all();
  return rows.map(({ service, ...doc }) => ({ ...doc, ...service }));
}

function versions(assetId: string, apiId: string) {
  return db.InventoryApiVersion.where({ apiId }).where(v => v.api.some(a => a.service.some({ assetId })));
}

export async function apiVersions(assetId: string, apiId: string, before?: number) {
  const rows = await versions(assetId, apiId).where(v => before ? v.version.lt(before) : everything())
    .orderBy(v => v.version.desc()).limit(51).select("version", "createdAt", "format", "bytes", "routes").all();
  if (!rows.length && !before) throw missing();
  return {
    versions: rows.slice(0, 50).map(({ createdAt, ...v }) => ({ ...v, at: createdAt.toISOString() })),
    nextBefore: rows.length > 50 ? rows[49]!.version : null,
  };
}

export async function apiChanges(assetId: string, q: z.infer<typeof apiComparison>) {
  const rows = await versions(assetId, q.apiId).where(v => v.version.in([q.from, q.to])).select("version", "manifest").all();
  const read = (version: number) => rows.find(v => v.version === version)?.manifest as ApiManifest | undefined;
  const a = read(q.from), b = read(q.to);
  if (!a || !b) throw missing();
  const key = q.method && q.path && q.method + " " + q.path;
  return {
    apiId: q.apiId, from: q.from, to: q.to, ...compareApis(a, b, q),
    ...(key && { presence: { from: !!a.operations[key], to: !!b.operations[key] } }),
  };
}

export async function saveApiDocument(event: H3Event, user: SessionUser, asset: Asset, input: z.infer<typeof apiUpload>) {
  await throttle(event, `inventory-api:${user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 });
  const { original, port, transport, host } = input;
  const parsed = inspectOpenApi(original);
  if (!parsed) throw sayError(400, "inventory.apiInvalid");
  const { history } = await inventoryPolicy(db, asset.customerId);
  const result = await db.transaction(async tx => {
    // Serialize deliveries on this service, including the first one. Check ownership under the lock.
    const [service] = await tx.rows(sql`SELECT id FROM "InventoryService" WHERE "assetId" = ${asset.id} AND port = ${port} AND transport = ${transport} FOR UPDATE`, { id: "text" });
    if (!service) throw sayError(404, "inventory.apiService");
    const scope = { serviceId: service.id, host };
    const { id: apiId } = await tx.InventoryApi.where(scope).select("id").first() ?? await tx.InventoryApi.select("id").create(scope);
    const latest = await tx.InventoryApiVersion.where({ apiId }).orderBy(v => v.version.desc()).select("version", "digest").first();
    if (latest?.digest === parsed.digest) return { apiId, version: latest.version, already: true };
    const version = (latest?.version ?? 0) + 1;
    await tx.InventoryApiVersion.select("id").create({
      apiId, version, byId: user.id, createdAt: new Date(), original, ...parsed, manifest: json(parsed.manifest),
    });
    if (history.keep !== "all") {
      const cutoff = history.keep === "months"
        ? sql`"createdAt" < (now() AT TIME ZONE 'UTC') - make_interval(months => ${history.months}::int)`
        : sql`version <= ${version - history.changes}`;
      await tx.run(sql`DELETE FROM "InventoryApiVersion" WHERE "apiId" = ${apiId} AND version < ${version} AND ${cutoff}`);
    }
    return { apiId, version, already: false };
  });
  const audit = result.already ? null : { actor: user, action: "updated_asset", entityType: "inventory", entityId: asset.id,
    metadata: { name: asset.key, format: "openapi", apiId: result.apiId, version: result.version } } as const;
  return { ...result, routes: parsed.routes, audit };
}

export async function originalApiDocument(event: H3Event, user: SessionUser, asset: Asset, apiId: string, version: number) {
  askedForByPerson(event);
  const may = inventoryMay(user);
  if (!may.export || !may.originals) throw sayError(403, "role");
  await exportLimit(event, user);
  const row = await versions(asset.id, apiId).where({ version }).select("original", "format")
    .include("api", a => a.select("host")).first();
  if (!row?.api) throw missing();
  await recordActivity(event, { actor: user, action: "exported_asset", entityType: "inventory", entityId: asset.id,
    metadata: { name: asset.key, format: "openapi", apiId, version } });
  setResponseHeaders(event, {
    "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": contentDisposition(row.api.host.slice(0, 80) + "-openapi-v" + version + "." + row.format),
  });
  return Buffer.from(row.original, "utf8");
}
