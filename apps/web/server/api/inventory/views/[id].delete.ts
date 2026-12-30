import { requireView } from "../../../utils/inventory/views";

/** One's own, or a shared one for somebody who sets up the inventory. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { view } = await requireView(event, user);
  await db.InventoryView.where({ id: view.id }).deleteFirst();
  if (view.shared) await recordActivity(event, { actor: user, action: "deleted_inventory_view", entityType: "inventory", entityId: null, metadata: { name: view.name } });
  return { ok: true };
});
