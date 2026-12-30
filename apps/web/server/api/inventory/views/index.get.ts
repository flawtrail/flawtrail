import { and, or } from "@flawtrail/db";
import { z } from "zod";
import { countAssets } from "../../../utils/inventory/list";

const query = z.object({ customer: z.string().min(1).max(64) });

/** The views that come with Flawtrail, and those that people saved, with how many assets are in each. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, customer);
  const saved = await db.InventoryView.where((v) => and(or(v.customerId.isNull(), v.customerId.eq(customerId)), or(v.userId.eq(user.id), v.shared.eq(true)))).orderBy([(v) => v.order.asc(), (v) => v.createdAt.asc()]).limit(50).all();
  const seen = await listRules(user, customerId);
  const count = async (query: Record<string, string>) => {
    const f = filterSchema.safeParse(query);
    return f.success ? countAssets(user, customerId, f.data, seen) : 0;
  };
  const items: { id: string; name: string; query: Record<string, string>; count: number; mine: boolean; shared: boolean }[] = [];
  // One after the other: each is a look through the whole inventory.
  for (const [id, query] of Object.entries(USUAL_VIEWS)) if (!query.owner || ownersSeen(seen).length) items.push({ id, name: "", query, count: await count(query), mine: false, shared: true });
  for (const v of saved) items.push({ id: v.id, name: v.name, query: v.query as Record<string, string>, count: await count(v.query as Record<string, string>), mine: v.userId === user.id, shared: v.shared });
  return { items };
});
