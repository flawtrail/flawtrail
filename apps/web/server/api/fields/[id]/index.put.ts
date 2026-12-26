// Keys and the entity can't change: engagements, findings and systems store
// values under the key, and themes and components refer to it.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const before = await prisma.fieldDefinition.findUnique({ where: { id: param(event) } });
  if (!before) notFound("That field");
  const f = validField({ entity: before.entity, ...(await readBody(event)) });
  if (f.key !== before.key) throw createError({ statusCode: 409, statusMessage: "A field's key can't change. Create a new field instead." });
  if (f.entity !== before.entity) throw createError({ statusCode: 409, statusMessage: "A field can't move to another kind of record. Create a new field instead." });
  const row = await prisma.fieldDefinition.update({ where: { id: before.id }, data: { ...f, order: before.order } });
  await recordActivity(event, { actor: user, action: "updated_field", entityType: "field", entityId: row.id, metadata: { entity: row.entity, key: row.key, label: row.label } });
  return row;
});
