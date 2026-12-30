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
