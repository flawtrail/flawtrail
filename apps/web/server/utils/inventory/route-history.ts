import { typePolicy } from "@flawtrail/core/inventory";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import { compareOperations } from "./schema-diff";
import { everything } from "@flawtrail/db";

export async function routesShown(customerId: string | null) {
  const policy = await inventoryPolicy(db, customerId);
  return typePolicy(policy, "service").shown && typePolicy(policy, "endpoint").shown;
}

// The caller has already checked the asset and matched the endpoint to it. The version index
// serves both the cursor and the sort. Never select schema documents for the timeline.
export async function routeHistory(endpointId: string, before?: number) {
  const page = await db.InventoryRouteRevision.where({ endpointId })
    .where(r => before ? r.version.lt(before) : everything())
    .orderBy(r => r.version.desc()).limit(21)
    .select("version", "observedAt", "changes", "sourceId", "schemaVersion", "state", "status").all();
  const rows = page.slice(0, 20);
  const ids = [...new Set(rows.flatMap(r => r.sourceId ? [r.sourceId] : []))];
  const names = new Map((ids.length ? await db.InventorySource.where(s => s.id.in(ids)).select("id", "name").all() : []).map(s => [s.id, s.name]));
  return {
    revisions: rows.map(({ observedAt, sourceId, ...row }) => ({ ...row, observedAt: observedAt.toISOString(), source: names.get(sourceId ?? "") ?? null })),
    nextBefore: page.length > 20 ? rows.at(-1)!.version : null,
  };
}

// Only revisions that introduced a schema belong in the pickers. No JSON on this query.
export async function schemaVersions(endpointId: string, before?: number) {
  const rows = await db.InventoryRouteRevision.where({ endpointId }).where(r => r.operation.isNotNull())
    .where(r => before ? r.version.lt(before) : everything())
    .orderBy(r => r.version.desc()).limit(51).select("version", "observedAt").all();
  return {
    versions: rows.slice(0, 50).map(r => ({ version: r.version, at: r.observedAt.toISOString() })),
    nextBefore: rows.length > 50 ? rows[49]!.version : null,
  };
}

// Scope both sides to the authorized operation, including when the supplied versions run backwards.
export async function schemaDiff(endpointId: string, from: number, to: number, page: number, agent: boolean) {
  const pair = await db.InventoryRouteRevision.where({ endpointId }).where(r => r.version.in([from, to]))
    .select("version", "operation").all();
  const left = pair.find(r => r.version === from)?.operation;
  const right = pair.find(r => r.version === to)?.operation;
  if (!left || !right) return;
  return { from, to, ...compareOperations(left, right, page, agent) };
}
