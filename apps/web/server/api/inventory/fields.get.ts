import { ASSET_TYPES, hiddenTypes, providerName } from "@flawtrail/core/inventory";
import { assetFields, inventoryPolicy } from "@flawtrail/db/inventory";
import { z } from "zod";

const query = z.object({ customer: z.string().min(1).max(64) });

/** What a form for an asset has: its fields, and the systems and providers to choose from. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  // A reviewer writes another value than the one that was suggested.
  if (!inventoryMay(user).edit && !inventoryMay(user).review) throw sayError(403, "role");
  const customerId = await requireInventoryOf(user, queryValid(event, query).customer);
  const [policy, defs, systems, providers] = await Promise.all([
    inventoryPolicy(db, customerId),
    assetFields(db),
    db.System.where(systemScope(user)).where({ customerId, archived: false }).orderBy((s) => s.name.asc()).select("id", "name").limit(1000).all(),
    db.InventoryAsset.where(inventoryScope(user)).where((a) => a.provider.neq("")).select("provider").distinct("provider").limit(200).all(),
  ]);
  const hidden = hiddenTypes(policy);
  return {
    /** The kinds that this inventory shows. */
    types: ASSET_TYPES.filter((t) => !hidden.includes(t)),
    /** What the settings suggest as tags. */
    tags: policy.tags.suggested,
    fields: defs.map((d) => ({ key: d.key, label: d.label, type: d.type, options: d.options, unit: d.unit, help: d.help, multiple: d.multiple, required: d.required, preset: d.preset ?? null, appliesTo: d.appliesTo as string[] })),
    systems,
    providers: [...new Set(["aws", "azure", "gcp", "cloudflare", "hetzner", "digitalocean", "ovh", ...providers.map((p) => p.provider)])].map((p) => providerName(p)),
  };
});
