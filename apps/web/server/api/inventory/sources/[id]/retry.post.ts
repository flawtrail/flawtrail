import { queuePluginSchedules } from "@flawtrail/db";
import { pluginSource } from "../../../../utils/plugins/inventory";
import { requireSource } from "../../../../utils/inventory/sources";

/** Asks a plugin again now, after it couldn't. The others send by themselves. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const source = await requireSource(user, param(event));
  if (source.kind !== "plugin" || source.state !== "active") throw sayError(400, "inventory.sources.cantRetry");
  const pluginId = source.key.slice(pluginSource("").length);
  const turns = await db.PluginSchedule.where({ pluginId }).where((s) => s.plugin.some((p) => p.enabled.eq(true))).select("name").all();
  if (!turns.length) throw sayError(400, "inventory.sources.cantRetry");
  // Without it, a plugin that waits a while after trouble goes on at once.
  await db.InventorySource.where({ id: source.id }).updateFirst({ problem: "" });
  for (const { name } of turns) await queuePluginSchedules(db, { pluginId, name });
  await recordActivity(event, { actor: user, action: "updated_inventory_source", entityType: "inventory", entityId: source.id, metadata: { name: source.name, retry: true } });
  return { ok: true };
});
