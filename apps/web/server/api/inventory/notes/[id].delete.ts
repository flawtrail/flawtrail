import { always } from "@flawtrail/db";
import { logChange } from "@flawtrail/db/inventory";

/** Whoever wrote it, or somebody who reviews the inventory. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const note = await db.InventoryNote.where({ id: param(event) }).where((n) => n.asset.some((a) => inventoryScope(user)(a))).select("id", "authorId").include("asset", (a) => always(a.select("id", "key", "customerId"))).first();
  if (!note) throw sayError(404, "missing.note");
  if (note.authorId !== user.id && !inventoryMay(user).review) throw sayError(403, "inventory.notYourNote");
  const by = await byPerson(user);
  await db.transaction(async (tx) => {
    await tx.InventoryNote.where({ id: note.id }).deleteFirst();
    await logChange(tx, note.asset, by, "note", "deleted", null, null);
  });
  await recordActivity(event, { actor: user, action: "deleted_asset_note", entityType: "inventory", entityId: note.asset.id, metadata: { name: note.asset.key } });
  return { ok: true };
});
