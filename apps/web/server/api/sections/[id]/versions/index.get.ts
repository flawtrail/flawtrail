// What a section said before, the newest first.
export default defineEventHandler(async (event) => {
  const { section, canWrite } = await requireSection(event);
  const rows = await db.ReportSectionVersion.where({ sectionId: section.id }).orderBy((v) => v.number.desc()).limit(200).select("number", "kind", "createdAt", "createdById", "via").all();
  const name = await namesOf(rows.map((r) => r.createdById));
  return { items: rows.map((r) => ({ number: r.number, kind: r.kind, date: r.createdAt.toISOString(), author: name.get(r.createdById ?? "") ?? "", via: r.via })), canRestore: canWrite };
});
