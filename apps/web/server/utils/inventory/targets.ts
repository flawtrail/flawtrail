import { OWN_INVENTORY } from "@flawtrail/core/inventory";
import { allOf, and, type On } from "@flawtrail/db";
import { z } from "zod";
import type { SessionUser } from "../auth";
import { filterSchema } from "../inventory";
import { assetsFor } from "./where";

// Changing many assets at once: those that were ticked, or all that a list shows.

export const targetSchema = z.union([
  z.object({ ids: z.array(z.string().max(64)).min(1).max(1000) }),
  z.object({ customer: z.string().min(1).max(64), filters: filterSchema }),
]);

/** The assets they mean, of those they can see. All of one customer: the policy and the history are kept for each. */
export async function targetsOf(user: SessionUser, t: z.output<typeof targetSchema>) {
  const which = "ids" in t ? allOf(inventoryScope(user), (a: On<"InventoryAsset">) => and(a.id.in(t.ids), a.mergedIntoId.isNull())) : await assetsFor(user, await requireInventoryOf(user, t.customer), t.filters);
  const assets = await db.InventoryAsset.where(which)
    .select("id", "customerId", "type", "key", "name", "tags", "inheritedTags", "state", "winners", "revision")
    .all();
  if (!assets.length) throw sayError(404, "inventory.noAssets");
  const whose = new Set(assets.map((a) => a.customerId));
  if (whose.size > 1) throw sayError(400, "inventory.customerFixed");
  return { assets, customerId: assets[0]!.customerId };
}
/** What an entry in the audit log says about them. */
export const namedIn = (assets: { key: string }[]) => ({ name: assets.length === 1 ? assets[0]!.key : `${assets.length} assets`, assets: assets.slice(0, 50).map((a) => a.key), count: assets.length });
export const whoseOf = (customerId: string | null) => customerId ?? OWN_INVENTORY;
