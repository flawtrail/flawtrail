import { there } from "@flawtrail/db";

// Archives the checklist. ?hard=1 deletes it for good, only while no
// engagement uses it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const r = await db.ChecklistTemplate.where({ id: param(event) }).include("checklists", (e) => e.count()).first();
  if (!r) notFound("That checklist");
  const hard = getQuery(event).hard === "1";
  if (hard && r.checklists) throw createError({ statusCode: 409, statusMessage: "An engagement uses this checklist. Archive it instead." });
  if (hard) there(await db.ChecklistTemplate.where({ id: r.id }).deleteFirst());
  else there(await db.ChecklistTemplate.where({ id: r.id }).updateFirst({ archived: true }));
  await recordActivity(event, { actor: user, action: "deleted_checklist", entityType: "checklist", entityId: r.id, metadata: { name: r.name, hard } });
  return { ok: true, archived: !hard };
});
