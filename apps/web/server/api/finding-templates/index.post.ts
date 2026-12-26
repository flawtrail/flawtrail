export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const b = await readValid(event, findingTemplateSchema);
  const row = await prisma.findingTemplate.create({ data: { ...templateData(b), createdById: user.id } });
  await recordActivity(event, { actor: user, action: "created_template", entityType: "template", entityId: row.id, metadata: { title: row.title, severity: row.severity } });
  return templateDetail(row);
});
