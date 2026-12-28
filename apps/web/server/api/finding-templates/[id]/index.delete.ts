// Archives the template. ?hard=1 deletes it for good, only while no finding
// was written from it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const row = await prisma.findingTemplate.findUnique({ where: { id: param(event) }, include: { _count: { select: { findings: true } } } });
  if (!row) notFound("That template");
  const hard = getQuery(event).hard === "1";
  if (hard && row._count.findings) throw createError({ statusCode: 409, statusMessage: "This template is used by a finding. Archive it instead." });
  if (hard) await prisma.findingTemplate.delete({ where: { id: row.id } });
  else await prisma.findingTemplate.update({ where: { id: row.id }, data: { archived: true } });
  await recordActivity(event, { actor: user, action: "deleted_template", entityType: "template", entityId: row.id, metadata: { title: row.title, hard } });
  return { ok: true, archived: !hard };
});
