import { and } from "@flawtrail/db";
import { holdValues, lockInventory, partsOf } from "@flawtrail/db/inventory";
import { z } from "zod";
import { orSay } from "../../../../utils/inventory/settings";

const id = z.string().min(1).max(64);
const body = z.object({
  /** The one they were looking at. */
  revision: z.number().int(),
  /** What another source says, or what it was before a change. */
  from: z.union([z.object({ fact: id }), z.object({ change: id, side: z.enum(["before", "after"]) })]),
});

/** Makes a value count that is known already. Whoever chose it holds it from then on, as if they had written it. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  const { revision, from } = await readValid(event, body);
  const by = await byPerson(user);
  const values = "fact" in from ? await ofFact(asset.id, from.fact) : await ofChange(await partsOf(db, [asset.id]), from.change, from.side);
  if (!values) throw sayError(404, "missing.value");
  await orSay(
    db.transaction(async (tx) => {
      await lockInventory(tx, asset.customerId);
      if ((await tx.InventoryAsset.where({ id: asset.id }).select("revision").first())?.revision !== revision) throw sayError(409, "inventory.changedMeanwhile");
      await holdValues(tx, asset, values, by);
    }),
  );
  await recordActivity(event, { actor: user, action: "updated_asset", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, fields: Object.keys(values) } });
  return { ok: true };
});

async function ofFact(assetId: string, factId: string): Promise<Record<string, unknown> | null> {
  const f = await db.InventoryFact.first({ id: factId, assetId });
  if (!f || ["tags", "tagsOff", "names"].includes(f.field)) return null;
  // The number of a network and whose it is belong together.
  const name = f.field === "asn" ? await db.InventoryFact.first({ assetId, sourceId: f.sourceId, field: "asnName" }) : null;
  return { [f.field]: f.value, ...(name && { asnName: name.value }) };
}
async function ofChange(parts: string[], changeId: string, side: "before" | "after"): Promise<Record<string, unknown> | null> {
  const c = await db.InventoryChange.where({ id: changeId }).where((x) => and(x.assetId.in(parts), x.kind.in(["changed", "filled"]))).first();
  return c ? { [c.what]: c[side] } : null;
}
