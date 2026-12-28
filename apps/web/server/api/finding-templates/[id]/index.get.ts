export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const row = await db.FindingTemplate.where({ id: param(event) }).include("findings", (f) => f.where((x) => x.engagement.some(wall(user))).count()).first();
  if (!row) notFound("That template");
  return templateDetail(row, row.findings);
});
