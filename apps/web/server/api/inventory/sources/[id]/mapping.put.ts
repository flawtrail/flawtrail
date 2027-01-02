import { mappingSchema } from "@flawtrail/core/inventory";
import { json } from "@flawtrail/db";
import { z } from "zod";
import { sourceToSet } from "../../../../utils/inventory/settings";

const body = z.object({
  fields: mappingSchema.shape.fields,
  /** Names from there that were matched with somebody here, and aren't to be any more. New ones are made in the review. */
  forget: z.array(z.string().max(200)).max(5000).default([]),
});

/** Which of a source's own fields go where. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const source = await sourceToSet(param(event));
  const b = await readValid(event, body);
  const mapping = await db.transaction(async (tx) => {
    const now = mappingSchema.safeParse((await tx.InventorySource.where({ id: source.id }).select("mapping").first())?.mapping).data;
    const next = { fields: b.fields, people: (now?.people ?? []).filter((p) => !b.forget.includes(p.name)) };
    await tx.InventorySource.where({ id: source.id }).updateFirst({ mapping: json(next) });
    return next;
  });
  await recordActivity(event, { actor: user, action: "updated_inventory_source", entityType: "inventory", entityId: source.id, metadata: { name: source.name, changed: ["mapping"] } });
  return { mapping };
});
