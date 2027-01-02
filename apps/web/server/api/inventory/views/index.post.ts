import { count, json } from "@flawtrail/db";
import { z } from "zod";

const body = z.object({ customer: z.string().min(1).max(64), name: z.string().trim().min(1).max(80), shared: z.boolean().default(false), query: filterSchema.extend({ sort: z.enum(SORTS).optional(), dir: z.enum(["asc", "desc"]).optional() }).partial() });

/** Keeps the filters of a list under a name: for oneself, or for everybody who sees this inventory. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const raw = await readBody<{ query?: Record<string, unknown> }>(event);
  const b = await readValid(event, body);
  const customerId = await requireInventoryOf(user, b.customer);
  if (b.shared && !inventoryMay(user).edit) throw sayError(403, "inventory.viewForYourself");
  if ((await count(db.InventoryView.where({ userId: user.id }))) >= 200) throw sayError(400, "inventory.tooManyViews");
  // As in the address of the page, only what is a filter. It was read above, so each of them is right.
  const query = Object.fromEntries(Object.entries(raw.query ?? {}).filter(([k, v]) => k in b.query && v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  const view = await db.InventoryView.create({ name: b.name, shared: b.shared, customerId, userId: user.id, query: json(query) });
  // One for oneself is nobody else's business.
  if (b.shared) await recordActivity(event, { actor: user, action: "shared_inventory_view", entityType: "inventory", entityId: null, metadata: { name: b.name } });
  return { id: view.id };
});
