import { and, there } from "@flawtrail/db";

// Keys and the entity can't change: engagements, findings and systems store
// values under the key, and themes and components refer to it.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const before = await db.FieldDefinition.where((f) => and(f.id.eq(param(event)), f.entity.in([...FIELD_ENTITIES]))).first();
  if (!before) notFound("That field");
  const f = validField({ entity: before.entity, ...(await readBody(event)) });
  if (f.key !== before.key) throw createError({ statusCode: 409, statusMessage: "You can't change a field's key. Create a new field instead." });
  if (f.entity !== before.entity) throw createError({ statusCode: 409, statusMessage: "A field can't be moved to another record type. Create a new field instead." });
  const row = there(await db.FieldDefinition.where({ id: before.id }).updateFirst({ ...f, order: before.order }));
  await recordActivity(event, { actor: user, action: "updated_field", entityType: "field", entityId: row.id, metadata: { entity: row.entity, key: row.key, label: row.label } });
  return row;
});
