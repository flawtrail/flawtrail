import { z } from "zod";
import { requireView } from "../../../utils/inventory/views";

const body = z.object({ name: z.string().trim().min(1).max(80), shared: z.boolean() });

/** Another name for a view, and whether everybody who sees this inventory has it. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const b = await readValid(event, body);
  const { view, mine } = await requireView(event, user);
  if (b.shared !== view.shared) {
    // Nobody takes a shared view for themselves.
    if (!mine) throw sayError(403, "inventory.notYourView");
    if (b.shared && !inventoryMay(user).edit) throw sayError(403, "inventory.viewForYourself");
  }
  await db.InventoryView.where({ id: view.id }).updateFirst(b);
  // One for oneself is nobody else's business.
  if (b.shared && !view.shared) await recordActivity(event, { actor: user, action: "shared_inventory_view", entityType: "inventory", entityId: null, metadata: { name: b.name } });
  else if (view.shared && (!b.shared || b.name !== view.name)) await recordActivity(event, { actor: user, action: "changed_inventory_view", entityType: "inventory", entityId: null, metadata: { name: b.name } });
  return { ok: true };
});
