import { z } from "zod";

const body = z.object({ archived: z.boolean() });

/** To the archive and back. What is in the field stays, and nothing new comes in while it is there. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const { archived } = await readValid(event, body);
  const field = await db.FieldDefinition.where({ id: param(event), entity: "asset" }).first();
  if (!field) throw sayError(404, "missing.field");
  if (field.builtIn && archived) throw sayError(409, "inventory.fieldStays");
  if (!!field.archivedAt === archived) return { ok: true };
  await db.FieldDefinition.where({ id: field.id }).updateFirst({ archivedAt: archived ? new Date() : null });
  await recordActivity(event, { actor: user, action: "updated_field", entityType: "field", entityId: field.id, metadata: { entity: "asset", key: field.key, label: field.label, archived } });
  return { ok: true };
});
