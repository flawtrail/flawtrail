import { logChange } from "@flawtrail/db/inventory";
import { z } from "zod";

export const noteSchema = z.object({ text: z.string().trim().min(1).max(10_000), /** The service on it that this is about. */ serviceId: z.string().max(64).nullable().default(null) });

export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  const b = await readValid(event, noteSchema);
  if (b.serviceId && !(await db.InventoryService.where({ id: b.serviceId, assetId: asset.id }).select("id").first())) throw sayError(404, "missing.service");
  const by = await byPerson(user);
  const note = await db.transaction(async (tx) => {
    const n = await tx.InventoryNote.create({ assetId: asset.id, authorId: user.id, ...b });
    // What it says isn't in the history: a note that somebody deletes is gone.
    await logChange(tx, asset, by, "note", "added", null, null);
    return n;
  });
  await recordActivity(event, { actor: user, action: "added_asset_note", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key } });
  return { id: note.id };
});
