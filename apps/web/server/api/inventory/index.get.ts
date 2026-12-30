import { OWN_INVENTORY } from "@flawtrail/core/inventory";
import { and, count, only, sql } from "@flawtrail/db";
import { overviewOf } from "../../utils/inventory/tree";
import { z } from "zod";

const query = z.object({ customer: z.string().max(64).optional() });

/** What stands beside the list: whose inventories there are, and the networks, addresses and domains of the chosen one. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer } = queryValid(event, query);
  const [customers, own] = await Promise.all([
    db.Customer.where(inventoryCustomers(user)).where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "key", "name").all(),
    inInventory(user, null),
  ]);
  const has = new Map((await db.rows(sql`SELECT COALESCE("customerId", ${OWN_INVENTORY}) AS id, count(*)::int AS n FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), a.mergedIntoId.isNull(), a.state.eq("active")))} GROUP BY 1`, { id: "text", n: "int" })).map((r) => [r.id, r.n]));
  const choices = [...(own ? [{ id: OWN_INVENTORY, key: "", name: "", count: has.get(OWN_INVENTORY) ?? 0 }] : []), ...customers.map((c) => ({ ...c, count: has.get(c.id) ?? 0 }))];
  // The one that was asked for, or the first with something in it.
  const chosen = choices.find((c) => c.id === customer) ?? [...choices].sort((a, b) => b.count - a.count)[0] ?? null;
  if (customer && chosen?.id !== customer) notFound("That inventory");
  if (!chosen) return { customers: [], customer: null, overview: null, review: 0, may: inventoryMay(user) };
  const customerId = chosen.id === OWN_INVENTORY ? null : chosen.id;
  const may = inventoryMay(user);
  const [overview, review] = await Promise.all([overviewOf(user, customerId), may.review ? count(db.InventoryProposal.where({ customerId, state: "open" })) : 0]);
  return { customers: choices, customer: chosen.id, overview, review, may };
});
