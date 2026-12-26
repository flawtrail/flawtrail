export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const f = validField(await readBody(event));
  if (await prisma.fieldDefinition.findUnique({ where: { entity_key: { entity: f.entity, key: f.key } } })) {
    throw createError({ statusCode: 409, statusMessage: `A ${f.entity} field with the key "${f.key}" already exists.` });
  }
  const last = await prisma.fieldDefinition.findFirst({ where: { entity: f.entity }, orderBy: { order: "desc" }, select: { order: true } });
  const row = await prisma.fieldDefinition.create({ data: { ...f, order: (last?.order ?? 0) + 1 } });
  await recordActivity(event, { actor: user, action: "created_field", entityType: "field", entityId: row.id, metadata: { entity: row.entity, key: row.key, label: row.label } });
  return row;
});
