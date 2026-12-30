import { OWN_INVENTORY, hiddenTypes, isAssetType } from "@flawtrail/core/inventory";
import { and, only, sql } from "@flawtrail/db";
import { allPolicies } from "@flawtrail/db/inventory";
import { reviewCount } from "../../utils/inventory/review";
import { openTo, overviewOf } from "../../utils/inventory/tree";
import { z } from "zod";

const query = z.object({
  customer: z.string().max(64).optional(),
  /** The one they had open last. Somebody else's by now is no error. */
  last: z.string().max(64).optional(),
  /** The page is about this asset: then it is the inventory that it is in. */
  asset: z.string().max(64).optional(),
  /** The network that is chosen, so that the tree is open there. */
  space: z.string().max(64).optional(),
  net: z.string().max(60).optional(),
});

/** What stands beside the list: whose inventories there are, and the networks, addresses and domains of the chosen one. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { asset, last, ...q } = queryValid(event, query);
  const about = asset ? await db.InventoryAsset.where({ id: asset }).where(inventoryScope(user)).select("customerId", "spaceId", "ipKey", "ipLast", "key").first() : null;
  const customer = about ? (about.customerId ?? OWN_INVENTORY) : q.customer;
  const [customers, own, policies] = await Promise.all([
    db.Customer.where(inventoryCustomers(user)).where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "key", "name").all(),
    inInventory(user, null),
    allPolicies(db),
  ]);
  const hidden = (customerId: string | null) => { const p = policies.get(customerId); return p ? hiddenTypes(p) : []; };
  const has = new Map<string, number>();
  for (const r of await db.rows(sql`SELECT "customerId" AS id, type, count(*)::int AS n FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), a.mergedIntoId.isNull(), a.state.eq("active")))} GROUP BY 1, 2`, { id: "text?", type: "text", n: "int" }))
    if (isAssetType(r.type) && !hidden(r.id).includes(r.type)) has.set(r.id ?? OWN_INVENTORY, (has.get(r.id ?? OWN_INVENTORY) ?? 0) + r.n);
  const choices = [...(own ? [{ id: OWN_INVENTORY, key: "", name: "", count: has.get(OWN_INVENTORY) ?? 0 }] : []), ...customers.map((c) => ({ ...c, count: has.get(c.id) ?? 0 }))];
  // The one that was asked for, or the first with something in it.
  const chosen = choices.find((c) => c.id === (customer ?? last)) ?? [...choices].sort((a, b) => b.count - a.count)[0] ?? null;
  if (customer && chosen?.id !== customer) throw sayError(404, "missing.inventory");
  if (!chosen) return { customers: [], customer: null, overview: null, open: {}, review: 0, may: inventoryMay(user) };
  const customerId = chosen.id === OWN_INVENTORY ? null : chosen.id;
  const may = inventoryMay(user);
  const [overview, review] = await Promise.all([overviewOf(user, customerId), may.review ? reviewCount(user, customerId) : 0]);
  const open = await openTo(user, customerId, overview.spaces, about ? { space: about.spaceId, net: about.ipKey ? about.key : undefined } : q);
  return { customers: choices, customer: chosen.id, overview, open, review, may };
});
