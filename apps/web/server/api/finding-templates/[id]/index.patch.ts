import { there } from "@flawtrail/db";

// Findings copy a template's text when they are created, so editing a template
// never changes findings already written from it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const id = param(event);
  const before = await db.FindingTemplate.first({ id });
  if (!before) notFound("That template");
  const b = await readValid(event, findingTemplatePatchSchema);
  if (b.language) checkReportLanguage(b.language, before.language);
  const change = {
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
  };
  const mine = db.FindingTemplate.where({ id }).include("findings", (f) => f.where((x) => x.engagement.some(wall(user))).count());
  const row = there(await mine.updateFirst(change));
  const action = b.archived === true && !before.archived ? "deleted_template" : "updated_template";
  await recordActivity(event, { actor: user, action, entityType: "template", entityId: id, metadata: { title: row.title, changed: Object.keys(b), ...(b.archived !== undefined ? { archived: b.archived } : {}) } });
  return templateDetail(row, row.findings);
});
