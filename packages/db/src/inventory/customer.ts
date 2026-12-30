import type { Db } from "../client";
import { count } from "../query";
import { sql } from "../sql";
import { lockInventory } from "./edit";
import { followSettings } from "./settings";

/** So many assets go in one step. Each has a good deal hanging on it, and others wait for the inventory meanwhile. */
export const DELETE_AT_ONCE = 5000;

/**
 * Deletes assets of a customer who has a great many, a step at a time, until so few are left that they can go together
 * with the customer, or until the time is up. Then somebody asks again.
 */
export async function thinInventoryOf(db: Db, customerId: string, ms: number, atOnce = DELETE_AT_ONCE): Promise<{ gone: number; left: number; more: boolean }> {
  const until = Date.now() + ms;
  for (let gone = 0; ; ) {
    const left = await count(db.InventoryAsset.where({ customerId }));
    if (left <= atOnce || Date.now() >= until) return { gone, left, more: left > atOnce };
    gone += await db.transaction(
      async (tx) => {
        await lockInventory(tx, customerId);
        return tx.run(sql`DELETE FROM "InventoryAsset" WHERE id IN (SELECT id FROM "InventoryAsset" WHERE "customerId" = ${customerId} ORDER BY id LIMIT ${atOnce})`);
      },
      { timeout: 60_000 },
    );
  }
}

/**
 * The whole inventory of a customer, for when the customer is deleted: its networks and assets with everything on them,
 * what waits for review, and the runs. Whatever was let in to it isn't any more. Files of pictures go when the worker
 * tidies up. Returns how many assets there were.
 */
export async function deleteInventoryOf(tx: Db, customerId: string): Promise<number> {
  await lockInventory(tx, customerId);
  const assets = await tx.InventoryAsset.where({ customerId }).deleteAndCount();
  await tx.InventorySpace.where({ customerId }).deleteAndCount();
  // These only say whose they are: nothing in the database takes them away.
  await tx.InventoryProposal.where({ customerId }).deleteAndCount();
  await tx.InventoryRun.where({ customerId }).deleteAndCount();
  await tx.InventoryCertificate.where({ customerId }).deleteAndCount();
  await tx.InventoryMerge.where({ customerId }).deleteAndCount();
  await tx.InventoryExternal.where({ scope: customerId }).deleteAndCount();

  await tx.run(sql`UPDATE "InventorySource" SET rules = jsonb_set(rules, '{customers}', (rules -> 'customers') - ${customerId}::text) WHERE rules -> 'customers' ? ${customerId}::text`);
  for (const table of [sql`"ApiToken"`, sql`"AgentConnection"`]) await tx.run(sql`UPDATE ${table} SET "inventoryOf" = array_remove("inventoryOf", ${customerId}::text) WHERE ${customerId}::text = ANY("inventoryOf")`);
  // No customer named there means every customer. So what was for this one alone is off now, not open for all.
  for (const part of ["findings", "engagements"])
    await tx.run(sql`UPDATE "InventoryPolicy" SET data = jsonb_set(jsonb_set(data, ARRAY[${part}::text, 'customers'], (data -> ${part}::text -> 'customers') - ${customerId}::text), ARRAY[${part}::text, 'mode'], CASE WHEN data -> ${part}::text -> 'customers' = jsonb_build_array(${customerId}::text) THEN '"off"'::jsonb ELSE data -> ${part}::text -> 'mode' END)
      WHERE data -> ${part}::text -> 'customers' ? ${customerId}::text`);
  if (assets) await followSettings(tx, {});
  return assets;
}
