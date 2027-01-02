import type { Policy } from "@flawtrail/core/inventory";
import type { Db } from "../client";
import { sql } from "../sql";

/** Deletes what is older than the settings keep. What counts now, and when something was seen first and last, isn't in the history. */
export async function tidyHistory(db: Db, assetIds: string[], policy: Policy): Promise<number> {
  const { keep, changes, months } = policy.history;
  if (keep === "all" || !assetIds.length) return 0;
  if (keep === "months") return db.run(sql`DELETE FROM "InventoryChange" WHERE "assetId" = ANY(${assetIds}::text[]) AND at < (now() AT TIME ZONE 'UTC') - make_interval(months => ${months}::int)`);
  return db.run(sql`
    DELETE FROM "InventoryChange" WHERE id IN (
      SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY "assetId" ORDER BY at DESC, id DESC) AS n FROM "InventoryChange" WHERE "assetId" = ANY(${assetIds}::text[])) x WHERE n > ${changes}::int
    )`);
}

/** Apply the customer's history policy to the observation timeline separately
 * from other edits. Keep the current comparison and its first/last timestamps. */
export async function tidyObservationHistory(db: Db, customerId: string | null, policy: Policy["history"]) {
  if (policy.keep === "all") return 0;
  const scope = customerId ?? "own";
  const rows = sql`FROM "InventorySignalEvent" h
    JOIN "InventorySignal" s ON s.id = h."signalId"
    JOIN "InventoryExternal" e ON e.id = s."externalId" WHERE e.scope = ${scope}`;
  const old = policy.keep === "months" ? sql`SELECT h.id ${rows}
      AND h.at < (now() AT TIME ZONE 'UTC') - make_interval(months => ${policy.months}::int)` :
    sql`SELECT id FROM (SELECT h.id, row_number() OVER (PARTITION BY e."assetId" ORDER BY h.at DESC, h.revision DESC, h.id DESC) AS n
         ${rows}) ranked WHERE n > ${policy.changes}::int`;
  return db.run(sql`DELETE FROM "InventorySignalEvent" WHERE id IN (${old})`);
}
