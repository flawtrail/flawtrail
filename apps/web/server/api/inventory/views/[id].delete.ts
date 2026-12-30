/** One's own, or a shared one for somebody who sets up the inventory. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const view = await db.InventoryView.where({ id: param(event) }).first();
  if (!view || (view.userId !== user.id && !view.shared) || !inInventory(user, view.customerId)) throw sayError(404, "missing.view");
  if (view.userId !== user.id && !inventoryMay(user).manage) throw sayError(403, "inventory.notYourView");
  await db.InventoryView.where({ id: view.id }).deleteFirst();
  if (view.shared) await recordActivity(event, { actor: user, action: "deleted_inventory_view", entityType: "inventory", entityId: null, metadata: { name: view.name } });
  return { ok: true };
});
