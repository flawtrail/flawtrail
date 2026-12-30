import { partsOf } from "@flawtrail/db/inventory";
import { sourceNames } from "../../../../utils/inventory/list";

/** What of an asset can belong to another machine: its ports, the names it was reported with, and what other systems call it. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "review");
  const [services, facts, externals, sources] = await Promise.all([
    db.InventoryService.where({ assetId: asset.id }).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).select("id", "port", "transport", "state", "name", "product", "version", "sourceId", "lastSeenAt").all(),
    db.InventoryFact.where({ assetId: asset.id }).where((f) => f.field.in(["names", "hostname"])).select("value", "sourceId").all(),
    db.InventoryExternal.where((e) => e.assetId.in([asset.id])).orderBy((e) => e.externalId.asc()).select("id", "externalId", "sourceId").all(),
    sourceNames(user),
  ]);
  const later = await partsOf(db, [asset.id]);
  const more = later.length > 1 ? await db.InventoryExternal.where((e) => e.assetId.in(later.filter((id) => id !== asset.id))).select("id", "externalId", "sourceId").all() : [];
  const names = new Map<string, Set<string>>();
  for (const f of facts) for (const n of [f.value].flat() as string[]) names.set(n, (names.get(n) ?? new Set()).add(sources.get(f.sourceId)?.name ?? ""));
  return {
    services: services.map(({ sourceId, lastSeenAt, ...s }) => ({ ...s, source: sources.get(sourceId ?? "")?.name ?? "", lastSeenAt: lastSeenAt.toISOString() })),
    names: [...names].map(([name, from]) => ({ name, source: [...from].filter(Boolean).join(", ") })).sort((a, b) => a.name.localeCompare(b.name)),
    externals: [...externals, ...more].map(({ sourceId, ...e }) => ({ ...e, source: sources.get(sourceId)?.name ?? "" })),
  };
});
