/** One's own, or a shared one for somebody who sets up the inventory. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const view = await db.InventoryView.where({ id: param(event) }).first();
  if (!view || (view.userId !== user.id && !view.shared) || !inInventory(user, view.customerId)) notFound("That view");
  if (view.userId !== user.id && !inventoryMay(user).manage) deny("Somebody else saved this view.");
  await db.InventoryView.where({ id: view.id }).deleteFirst();
  return { ok: true };
});
