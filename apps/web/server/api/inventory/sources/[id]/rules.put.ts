import { sourceRulesSchema } from "@flawtrail/core/inventory";
import { json } from "@flawtrail/db";
import { followSettings } from "@flawtrail/db/inventory";
import { rulesFor, sourceToSet } from "../../../../utils/inventory/settings";

/** What a source may do. A field can belong to one source only, so giving it to this one takes it from another. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const source = await sourceToSet(param(event));
  const said = await rulesFor(await readValid(event, sourceRulesSchema));
  const same = [...said.customers].sort().join() === [...source.may.customers].sort().join();
  const rules = { ...said, chosen: source.may.chosen || !same };
  const taken = await db.transaction(async (tx) => {
    const others = (await tx.InventorySource.where((s) => s.id.neq(source.id)).select("id", "name", "rules").all()).flatMap((s) => {
      const theirs = s.rules as { leads?: string[] };
      const left = theirs.leads?.filter((f) => !rules.leads.includes(f));
      return left && left.length < theirs.leads!.length ? [{ ...s, rules: { ...theirs, leads: left } }] : [];
    });
    for (const o of others) await tx.InventorySource.where({ id: o.id }).updateFirst({ rules: json(o.rules) });
    await tx.InventorySource.where({ id: source.id }).updateFirst({ rules: json(rules) });
    // Where several say something about one of these, another answer can count now.
    const moved = [...source.may.leads.filter((f) => !rules.leads.includes(f)), ...rules.leads.filter((f) => !source.may.leads.includes(f))];
    if (moved.length) await followSettings(tx, { leads: { sourceId: source.id, fields: moved } });
    return others.map((o) => o.name);
  });
  const changed = (Object.keys(rules) as (keyof typeof rules)[]).filter((k) => JSON.stringify(rules[k]) !== JSON.stringify(source.may[k]));
  if (changed.length) await recordActivity(event, { actor: user, action: "updated_inventory_source", entityType: "inventory", entityId: source.id, metadata: { name: source.name, changed } });
  return { rules, taken };
});
