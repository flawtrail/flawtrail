import { always } from "@flawtrail/db";
import { z } from "zod";

const body = z.object({ text: z.string().trim().min(1).max(10_000), serviceId: z.string().max(64).nullable().default(null) });

/** Only whoever wrote it changes what it says. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const note = await db.InventoryNote.where({ id: param(event) }).where((n) => n.asset.some((a) => inventoryScope(user)(a))).include("asset", (a) => always(a.select("key"))).first();
  if (!note) throw sayError(404, "missing.note");
  if (note.authorId !== user.id) throw sayError(403, "inventory.notYourNote");
  const b = await readValid(event, body);
  if (b.serviceId && !(await db.InventoryService.where({ id: b.serviceId, assetId: note.assetId }).select("id").first())) throw sayError(404, "missing.service");
  await db.InventoryNote.where({ id: note.id }).updateFirst(b);
  await recordActivity(event, { actor: user, action: "changed_asset_note", entityType: "inventory", entityId: note.assetId, metadata: { name: note.asset.key } });
  return { ok: true };
});
