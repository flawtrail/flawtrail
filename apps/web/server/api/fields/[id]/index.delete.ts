// Removing a field hides it everywhere; values already stored on records stay.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const row = await prisma.fieldDefinition.findUnique({ where: { id: param(event) } });
  if (!row) notFound("That field");
  await prisma.fieldDefinition.delete({ where: { id: row.id } });
  await recordActivity(event, { actor: user.id, action: "deleted_field", entityType: "field", entityId: row.id, metadata: { entity: row.entity, key: row.key, label: row.label } });
  return { ok: true };
});
