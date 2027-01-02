import type { Row } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";

/** A saved view that somebody may change or delete: one's own, or a shared one for somebody who sets up the inventory. */
export async function requireView(event: H3Event, user: SessionUser): Promise<{ view: Row<"InventoryView">; mine: boolean }> {
  const view = await db.InventoryView.where({ id: param(event) }).first();
  const mine = view?.userId === user.id;
  if (!view || (!mine && !view.shared) || !inInventory(user, view.customerId)) throw sayError(404, "missing.view");
  if (!mine && !inventoryMay(user).manage) throw sayError(403, "inventory.notYourView");
  return { view, mine };
}
