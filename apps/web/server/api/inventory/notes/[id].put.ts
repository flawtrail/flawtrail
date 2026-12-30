import { z } from "zod";

const body = z.object({ text: z.string().trim().min(1).max(10_000), serviceId: z.string().max(64).nullable().default(null) });

/** Only whoever wrote it changes what it says. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const note = await db.InventoryNote.where({ id: param(event) }).where((n) => n.asset.some((a) => inventoryScope(user)(a))).first();
  if (!note) notFound("That note");
  if (note.authorId !== user.id) deny("Somebody else wrote this note.");
  const b = await readValid(event, body);
  if (b.serviceId && !(await db.InventoryService.where({ id: b.serviceId, assetId: note.assetId }).select("id").first())) notFound("That service");
  await db.InventoryNote.where({ id: note.id }).updateFirst(b);
  return { ok: true };
});
