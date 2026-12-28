import { there } from "@flawtrail/db";

// Archives the template. ?hard=1 deletes it for good, only while no finding
// was written from it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  const row = await db.FindingTemplate.where({ id: param(event) }).include("findings", (f) => f.count()).first();
  if (!row) notFound("That template");
  const hard = getQuery(event).hard === "1";
  if (hard && row.findings) throw createError({ statusCode: 409, statusMessage: "This template is used by a finding. Archive it instead." });
  if (hard) there(await db.FindingTemplate.where({ id: row.id }).deleteFirst());
  else there(await db.FindingTemplate.where({ id: row.id }).updateFirst({ archived: true }));
  await recordActivity(event, { actor: user, action: "deleted_template", entityType: "template", entityId: row.id, metadata: { title: row.title, hard } });
  return { ok: true, archived: !hard };
});
