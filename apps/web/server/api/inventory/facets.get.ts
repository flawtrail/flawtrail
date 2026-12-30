import { and, joined, only, sql } from "@flawtrail/db";
import { assetsWhere, filterSchema, OWNERS } from "../../utils/inventory";
import { z } from "zod";

const query = filterSchema.pick({ kind: true, space: true, net: true, provider: true, region: true, registered: true, state: true }).extend({ customer: z.string().min(1).max(64) });
const MOST = 200;

/** What there is to filter by in this part of the inventory, with how many assets have it. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const q = queryValid(event, query);
  const customerId = await requireInventoryOf(user, q.customer);
  const from = only("InventoryAsset", (a) => and(inventoryScope(user)(a), assetsWhere(customerId, q)(a)));
  const shown = joined(OWNERS.map((o) => sql`${o}`), ", ");
  const [tags, owners, one, open] = await Promise.all([
    db.rows(sql`SELECT t.tag, count(DISTINCT "InventoryAsset".id)::int AS n, count(DISTINCT "InventoryAsset".id) FILTER (WHERE t.own)::int AS own FROM ${from}
      CROSS JOIN LATERAL (SELECT unnest(tags) AS tag, true AS own UNION ALL SELECT unnest("inheritedTags"), false) t GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${MOST}`, { tag: "text", n: "int", own: "int" }),
    db.rows(sql`SELECT CASE WHEN c."userId" IS NOT NULL THEN 'user:' || c."userId" WHEN c."groupId" IS NOT NULL THEN 'group:' || c."groupId" ELSE 'name:' || c.name END AS id, min(COALESCE(u.name, g.name, c.name)) AS name, count(DISTINCT c."assetId")::int AS n
      FROM ${from} JOIN "InventoryContact" c ON c."assetId" = "InventoryAsset".id AND c.field IN (${shown}) LEFT JOIN "User" u ON u.id = c."userId" LEFT JOIN "Group" g ON g.id = c."groupId" GROUP BY 1 ORDER BY 3 DESC, 2 LIMIT ${MOST}`, { id: "text", name: "text", n: "int" }),
    db.rows(sql`SELECT exposure, environment, "systemId" AS system, count(*)::int AS n FROM ${from} GROUP BY 1, 2, 3`, { exposure: "text", environment: "text", system: "text?", n: "int" }),
    db.rows(sql`SELECT s.port, s.transport, count(*)::int AS n FROM ${from} JOIN "InventoryService" s ON s."assetId" = "InventoryAsset".id AND s.state = 'open' GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30`, { port: "int", transport: "text", n: "int" }),
  ]);
  const sum = (key: "exposure" | "environment" | "system") => {
    const out = new Map<string, number>();
    for (const r of one) out.set(r[key] ?? "", (out.get(r[key] ?? "") ?? 0) + r.n);
    return out;
  };
  const systems = sum("system");
  const names = await db.System.where((s) => s.id.in([...systems.keys()].filter(Boolean))).where(systemScope(user)).orderBy((s) => s.name.asc()).select("id", "key", "name").all();
  return {
    total: one.reduce((n, r) => n + r.n, 0),
    tags: tags.map((t) => ({ tag: t.tag, count: t.n, own: t.own })),
    owners: owners.map((o) => ({ ...o, count: o.n })),
    exposure: Object.fromEntries(sum("exposure")),
    environments: [...sum("environment")].filter(([e]) => e).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    systems: names.map((s) => ({ ...s, count: systems.get(s.id) ?? 0 })),
    ports: open.map((p) => ({ port: `${p.port}/${p.transport}`, count: p.n })),
  };
});
