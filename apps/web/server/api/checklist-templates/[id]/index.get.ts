export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const r = await prisma.checklistTemplate.findUnique({ where: { id: param(event) }, include: { _count: { select: { checklists: { where: { engagement: wall(user) } } } } } });
  if (!r) notFound("That checklist");
  return { id: r.id, name: r.name, description: r.description, archived: r.archived, items: templateChecklistItems(r.items), usedBy: r._count.checklists, updatedAt: r.updatedAt.toISOString() };
});
