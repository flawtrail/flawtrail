export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const r = await db.ChecklistTemplate.where({ id: param(event) }).include("checklists", (e) => e.where((en) => en.engagement.some(wall(user))).count()).first();
  if (!r) notFound("That checklist");
  return { id: r.id, name: r.name, description: r.description, archived: r.archived, items: templateChecklistItems(r.items), usedBy: r.checklists, updatedAt: r.updatedAt.toISOString() };
});
