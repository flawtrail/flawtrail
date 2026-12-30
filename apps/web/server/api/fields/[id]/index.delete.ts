import { and, there } from "@flawtrail/db";

// Removing a field hides it everywhere; values already stored on records stay.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const row = await db.FieldDefinition.where((f) => and(f.id.eq(param(event)), f.entity.in([...FIELD_ENTITIES]))).first();
  if (!row) notFound("That field");
  there(await db.FieldDefinition.where({ id: row.id }).deleteFirst());
  await recordActivity(event, { actor: user.id, action: "deleted_field", entityType: "field", entityId: row.id, metadata: { entity: row.entity, key: row.key, label: row.label } });
  return { ok: true };
});
