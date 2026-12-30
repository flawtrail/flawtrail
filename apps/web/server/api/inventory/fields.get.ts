import { providerName } from "@flawtrail/core/inventory";
import { assetFields } from "@flawtrail/db/inventory";
import { z } from "zod";

const query = z.object({ customer: z.string().min(1).max(64) });

/** What a form for an asset has: its fields, and the systems and providers to choose from. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const customerId = await requireInventoryOf(user, queryValid(event, query).customer);
  const [defs, systems, providers] = await Promise.all([
    assetFields(db),
    db.System.where(systemScope(user)).where({ customerId, archived: false }).orderBy((s) => s.name.asc()).select("id", "name").limit(1000).all(),
    db.InventoryAsset.where(inventoryScope(user)).where((a) => a.provider.neq("")).select("provider").distinct("provider").limit(200).all(),
  ]);
  return {
    fields: defs.map((d) => ({ key: d.key, label: d.label, type: d.type, options: d.options, unit: d.unit, help: d.help, multiple: d.multiple, required: d.required, appliesTo: d.appliesTo as string[] })),
    systems,
    providers: [...new Set(["aws", "azure", "gcp", "cloudflare", "hetzner", "digitalocean", "ovh", ...providers.map((p) => p.provider)])].map((p) => providerName(p)),
  };
});
