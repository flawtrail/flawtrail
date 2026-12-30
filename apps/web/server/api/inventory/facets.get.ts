import { ENVIRONMENT_FIELD, isWho } from "@flawtrail/core/inventory";
import { and, only, sql } from "@flawtrail/db";
import { assetsWhere, filterSchema, listRules, ownersSeen } from "../../utils/inventory";
import { z } from "zod";

const query = filterSchema.pick({ kind: true, space: true, net: true, provider: true, region: true, registered: true, state: true }).extend({ customer: z.string().min(1).max(64) });
const MOST = 200;
/** Of one field: one with more values than that is searched for, not picked from a list. */
const VALUES = 50;

/** What there is to filter by in this part of the inventory, with how many assets have it. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const q = queryValid(event, query);
  const customerId = await requireInventoryOf(user, q.customer);
  const seen = await listRules(user, customerId);
  const from = only("InventoryAsset", (a) => and(inventoryScope(user)(a), assetsWhere(customerId, q, seen)(a)));
  // Those that have a filter of their own already aren't here twice.
  const mine = [...seen.fields.values()].filter((d) => d.filterable && d.key !== ENVIRONMENT_FIELD && !OWNERS.includes(d.key));
  const who = [...ownersSeen(seen), ...mine.filter((d) => isWho(d.type)).map((d) => d.key)];
  const [tags, people, one, open, values] = await Promise.all([
    db.rows(sql`SELECT t.tag, count(DISTINCT "InventoryAsset".id)::int AS n, count(DISTINCT "InventoryAsset".id) FILTER (WHERE t.own)::int AS own FROM ${from}
      CROSS JOIN LATERAL (SELECT unnest(tags) AS tag, true AS own UNION ALL SELECT unnest("inheritedTags"), false) t GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${MOST}`, { tag: "text", n: "int", own: "int" }),
    // Owner is one filter for the two fields that say it.
    db.rows(sql`SELECT CASE WHEN c.field = ANY(${OWNERS}::text[]) THEN '' ELSE c.field END AS field, CASE WHEN c."userId" IS NOT NULL THEN 'user:' || c."userId" WHEN c."groupId" IS NOT NULL THEN 'group:' || c."groupId" ELSE 'name:' || c.name END AS id, min(COALESCE(u.name, g.name, c.name)) AS name, count(DISTINCT c."assetId")::int AS n
      FROM ${from} JOIN "InventoryContact" c ON c."assetId" = "InventoryAsset".id AND c.field = ANY(${who}::text[]) LEFT JOIN "User" u ON u.id = c."userId" LEFT JOIN "Group" g ON g.id = c."groupId" GROUP BY 1, 2 ORDER BY 4 DESC, 3 LIMIT 2000`, { field: "text", id: "text", name: "text", n: "int" }),
    db.rows(sql`SELECT exposure, environment, "systemId" AS system, count(*)::int AS n FROM ${from} GROUP BY 1, 2, 3`, { exposure: "text", environment: "text", system: "text?", n: "int" }),
    db.rows(sql`SELECT s.port, s.transport, count(*)::int AS n FROM ${from} JOIN "InventoryService" s ON s."assetId" = "InventoryAsset".id AND s.state = 'open' GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30`, { port: "int", transport: "text", n: "int" }),
    db.rows(sql`SELECT key, value, n FROM (SELECT f.key, v.value, count(*)::int AS n, row_number() OVER (PARTITION BY f.key ORDER BY count(*) DESC, v.value) AS place FROM ${from}
      CROSS JOIN LATERAL jsonb_each("InventoryAsset".fields) f CROSS JOIN LATERAL jsonb_array_elements(CASE jsonb_typeof(f.value) WHEN 'array' THEN f.value ELSE jsonb_build_array(f.value) END) v
      WHERE f.key = ANY(${mine.filter((d) => !isWho(d.type)).map((d) => d.key)}::text[]) GROUP BY 1, 2) x WHERE place <= ${VALUES} ORDER BY key, place`, { key: "text", value: "json", n: "int" }),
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
    owners: people.filter((o) => !o.field).slice(0, MOST).map((o) => ({ id: o.id, name: o.name, count: o.n })),
    exposure: Object.fromEntries(sum("exposure")),
    environments: [...(seen.fields.has(ENVIRONMENT_FIELD) ? sum("environment") : [])].filter(([e]) => e).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    systems: names.map((s) => ({ ...s, count: systems.get(s.id) ?? 0 })),
    ports: open.map((p) => ({ port: `${p.port}/${p.transport}`, count: p.n })),
    /** The fields that the settings let one filter by. A person or a group is said as in owners. */
    fields: mine.map((d) => ({
      key: d.key,
      label: d.label,
      type: d.type,
      values: isWho(d.type) ? people.filter((o) => o.field === d.key).slice(0, VALUES).map((o) => ({ value: o.id as unknown, name: o.name, count: o.n })) : values.filter((v) => v.key === d.key).map((v) => ({ value: v.value as unknown, name: "", count: v.n })),
    })),
  };
});
