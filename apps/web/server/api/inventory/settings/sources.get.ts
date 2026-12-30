import { ASSET_TYPES, mappingSchema, type SourceKind } from "@flawtrail/core/inventory";
import { assetFields, withRules } from "@flawtrail/db/inventory";
import { pluginSource } from "../../../utils/plugins/inventory";
import { SOURCE_FIELDS } from "../../../utils/inventory/settings";

/** What each source may do, whose inventories it reaches, and which of its fields go where. */
export default defineEventHandler(async (event) => {
  await requireInventory(event, "manage");
  const [sources, customers, fields, turns, plugins] = await Promise.all([
    db.InventorySource.orderBy([(s) => s.kind.asc(), (s) => s.name.asc()]).all(),
    db.Customer.orderBy((c) => c.name.asc()).select("id", "key", "name", "archived").all(),
    assetFields(db),
    db.PluginSchedule.select("pluginId").all(),
    db.Plugin.select("id").all(),
  ]);
  const looking = new Map(turns.map((t) => [pluginSource(t.pluginId), t.pluginId]));
  return {
    items: sources.map((s) => ({
      id: s.id,
      kind: s.kind as SourceKind,
      name: s.name,
      state: s.state,
      rules: withRules(s).may,
      mapping: mappingSchema.safeParse(s.mapping).data ?? { fields: [], people: [] },
      lastRunAt: s.lastRunAt?.toISOString() ?? null,
      /** The same, when that one looks by itself. */
      looks: looking.get(s.key) ?? null,
      /** The plugin behind it, while it is installed. */
      plugin: plugins.find((p) => pluginSource(p.id) === s.key)?.id ?? null,
    })),
    customers,
    types: ASSET_TYPES,
    /** Columns that every asset has come first, without a label: their names are in the page's own words. */
    fields: [...SOURCE_FIELDS.map((key) => ({ key: key as string, label: "", type: "text", sources: [] as string[] })), ...fields.map((f) => ({ key: f.key, label: f.label, type: f.type as string, sources: f.sources as string[] }))],
  };
});
