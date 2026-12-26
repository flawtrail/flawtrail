export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const b = await readValid(event, checklistTemplateSchema);
  const row = await prisma.checklistTemplate.create({ data: { name: b.name, description: b.description, items: b.items as object[], createdById: user.id } });
  await recordActivity(event, { actor: user, action: "created_checklist", entityType: "checklist", entityId: row.id, metadata: { name: row.name, items: b.items.length } });
  return { id: row.id, name: row.name, description: row.description, archived: row.archived, items: b.items, usedBy: 0, updatedAt: row.updatedAt.toISOString() };
});
