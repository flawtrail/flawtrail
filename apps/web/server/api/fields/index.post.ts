export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const f = validField(await readBody(event));
  if (await db.FieldDefinition.first({ entity: f.entity, key: f.key })) {
    throw createError({ statusCode: 409, statusMessage: `A ${f.entity} field with the key "${f.key}" already exists.` });
  }
  const last = await db.FieldDefinition.where({ entity: f.entity }).orderBy((f) => f.order.desc()).select("order").first();
  const row = await db.FieldDefinition.create({ ...f, order: (last?.order ?? 0) + 1 });
  await recordActivity(event, { actor: user, action: "created_field", entityType: "field", entityId: row.id, metadata: { entity: row.entity, key: row.key, label: row.label } });
  return row;
});
