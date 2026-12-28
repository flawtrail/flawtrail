import { json, there } from "@flawtrail/db";

// Engagements copy the items when they start a checklist, so editing the
// template never changes checklists already in use.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const id = param(event);
  const before = await db.ChecklistTemplate.first({ id });
  if (!before) notFound("That checklist");
  const b = await readValid(event, checklistTemplatePatchSchema);
  const r = there(await db.ChecklistTemplate.where({ id })
    .include("checklists", (e) => e.where((en) => en.engagement.some(wall(user))).count())
    .updateFirst({ name: b.name, description: b.description, items: json(b.items), archived: b.archived }));
  const action = b.archived === true && !before.archived ? "deleted_checklist" : "updated_checklist_template";
  await recordActivity(event, { actor: user, action, entityType: "checklist", entityId: id, metadata: { name: r.name, changed: Object.keys(b), ...(b.items ? { items: b.items.length } : {}) } });
  return { id: r.id, name: r.name, description: r.description, archived: r.archived, items: templateChecklistItems(r.items), usedBy: r.checklists, updatedAt: r.updatedAt.toISOString() };
});
