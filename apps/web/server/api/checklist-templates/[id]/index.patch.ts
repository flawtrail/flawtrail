// Engagements copy the items when they start a checklist, so editing the
// template never changes checklists already in use.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const id = param(event);
  const before = await prisma.checklistTemplate.findUnique({ where: { id } });
  if (!before) notFound("That checklist");
  const b = await readValid(event, checklistTemplatePatchSchema);
  const r = await prisma.checklistTemplate.update({
    where: { id },
    data: { name: b.name, description: b.description, items: b.items as object[] | undefined, archived: b.archived },
    include: { _count: { select: { checklists: { where: { engagement: wall(user) } } } } },
  });
  const action = b.archived === true && !before.archived ? "deleted_checklist" : "updated_checklist_template";
  await recordActivity(event, { actor: user, action, entityType: "checklist", entityId: id, metadata: { name: r.name, changed: Object.keys(b), ...(b.items ? { items: b.items.length } : {}) } });
  return { id: r.id, name: r.name, description: r.description, archived: r.archived, items: templateChecklistItems(r.items), usedBy: r._count.checklists, updatedAt: r.updatedAt.toISOString() };
});
