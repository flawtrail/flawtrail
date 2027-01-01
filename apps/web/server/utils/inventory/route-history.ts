import { typePolicy } from "@flawtrail/core/inventory";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import { everything } from "@flawtrail/db";

export async function routesShown(customerId: string | null) {
  const policy = await inventoryPolicy(db, customerId);
  return typePolicy(policy, "service").shown && typePolicy(policy, "endpoint").shown;
}

// The caller has already checked the asset and matched the endpoint to it. The version index
// serves both the cursor and the sort. Never select schema documents for a timeline or an agent.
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
