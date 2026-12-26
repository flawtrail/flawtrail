// Archives the checklist. ?hard=1 deletes it for good, only while no
// engagement uses it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const r = await prisma.checklistTemplate.findUnique({ where: { id: param(event) }, include: { _count: { select: { checklists: true } } } });
  if (!r) notFound("That checklist");
  const hard = getQuery(event).hard === "1";
  if (hard && r._count.checklists) throw createError({ statusCode: 409, statusMessage: "An engagement uses this checklist. Archive it instead." });
  if (hard) await prisma.checklistTemplate.delete({ where: { id: r.id } });
  else await prisma.checklistTemplate.update({ where: { id: r.id }, data: { archived: true } });
  await recordActivity(event, { actor: user, action: "deleted_checklist", entityType: "checklist", entityId: r.id, metadata: { name: r.name, hard } });
  return { ok: true, archived: !hard };
});
