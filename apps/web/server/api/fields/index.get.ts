import { z } from "zod";
import { sql } from "@flawtrail/db";

const query = z.object({ entity: z.enum(FIELD_ENTITIES).optional() });

// Custom fields for engagements, findings and systems; those of assets are in the settings of the inventory. Everyone signed in can
// read the definitions (they label values everywhere); fields.manage edits them,
// and only then hears how many records of all customers have a value.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const { entity } = queryValid(event, query);
  const fields = await db.FieldDefinition.where((f) => (entity ? f.entity.eq(entity) : f.entity.in([...FIELD_ENTITIES]))).orderBy([(f) => f.entity.asc(), (f) => f.order.asc(), (f) => f.label.asc()]).all();
  const row = (f: (typeof fields)[number], usedIn: number | null) => ({ ...f, createdAt: f.createdAt.toISOString(), updatedAt: f.updatedAt.toISOString(), usedIn });
  if (!can(user, "fields.manage")) return fields.map((f) => row(f, null));
  const keys = (e: string) => fields.filter((f) => f.entity === e).map((f) => f.key);
  // How many records hold a value for each field.
  const counts = await db.rows(sql`
    SELECT 'engagement' AS entity, k.key, COUNT(e.id) AS n FROM unnest(${keys("engagement")}::text[]) AS k(key)
      LEFT JOIN "Engagement" e ON e.fields ? k.key GROUP BY k.key
    UNION ALL
    SELECT 'finding', k.key, COUNT(f.id) FROM unnest(${keys("finding")}::text[]) AS k(key)
      LEFT JOIN "Finding" f ON f.fields ? k.key GROUP BY k.key
    UNION ALL
    SELECT 'system', k.key, COUNT(s.id) FROM unnest(${keys("system")}::text[]) AS k(key)
      LEFT JOIN "System" s ON s.fields ? k.key GROUP BY k.key`, { entity: "text", key: "text", n: "bigint" });
  const used = new Map(counts.map((c) => [`${c.entity}:${c.key}`, Number(c.n)]));
  return fields.map((f) => row(f, used.get(`${f.entity}:${f.key}`) ?? 0));
});
