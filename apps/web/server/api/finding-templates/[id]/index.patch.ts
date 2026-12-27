// Findings copy a template's text when they are created, so editing a template
// never changes findings already written from it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const id = param(event);
  const before = await prisma.findingTemplate.findUnique({ where: { id } });
  if (!before) notFound("That template");
  const b = await readValid(event, findingTemplatePatchSchema);
  if (b.language) checkReportLanguage(b.language, before.language);
  const row = await prisma.findingTemplate.update({
    where: { id },
    data: {
      title: b.title,
      category: b.category,
      severity: b.severity,
      cvssVector: validCvss(b.cvssVector),
      cwe: b.cwe,
      owasp: b.owasp,
      references: b.references,
      tags: b.tags?.map((t) => t.toLowerCase()),
      language: b.language,
      archived: b.archived,
      ...narrativeData(b),
    },
    include: { _count: { select: { findings: { where: { engagement: wall(user) } } } } },
  });
  const action = b.archived === true && !before.archived ? "deleted_template" : "updated_template";
  await recordActivity(event, { actor: user, action, entityType: "template", entityId: id, metadata: { title: row.title, changed: Object.keys(b), ...(b.archived !== undefined ? { archived: b.archived } : {}) } });
  return templateDetail(row, row._count.findings);
});
