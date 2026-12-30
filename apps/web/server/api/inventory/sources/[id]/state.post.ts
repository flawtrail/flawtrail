import { json } from "@flawtrail/db";
import { z } from "zod";
import { requireSource } from "../../../../utils/inventory/sources";

const body = z.object({ state: z.enum(["active", "paused", "disconnected"]) });

/** Pauses a source, lets it go on, or disconnects it. What it said before stays, with where it came from. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const source = await requireSource(user, param(event));
  const { state } = await readValid(event, body);
  if (source.state === state) return { ok: true };
  // Connecting it again starts with nobody's inventory, as the first time: an administrator says again whose it may reach.
  await db.InventorySource.where({ id: source.id }).updateFirst({ state, ...(state === "disconnected" && { problem: "", rules: json({ ...source.may, customers: [], everyMinutes: 0 }) }) });
  await recordActivity(event, { actor: user, action: "updated_inventory_source", entityType: "inventory", entityId: source.id, metadata: { name: source.name, state } });
  return { ok: true };
});
