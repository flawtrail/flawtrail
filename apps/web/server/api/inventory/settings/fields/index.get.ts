import { fieldUse, assetFields } from "@flawtrail/db/inventory";

/** The fields of assets, also those in the archive, with how many assets have something in them. */
export default defineEventHandler(async (event) => {
  await requireInventory(event, "manage");
  const fields = await assetFields(db, { archived: true });
  const used = await fieldUse(db, fields.map((f) => f.key));
  return {
    items: fields.map((f) => ({
      id: f.id, key: f.key, label: f.label, type: f.type, options: f.options, required: f.required, help: f.help, appliesTo: f.appliesTo, multiple: f.multiple, preset: f.preset ?? null, unit: f.unit, rules: f.rules, shared: f.shared, filterable: f.filterable, sources: f.sources,
      builtIn: f.builtIn, archived: !!f.archivedAt, usedIn: used.get(f.key) ?? 0,
    })),
  };
});
