import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const row = await db.Snippet.first({ id: param(event) });
  if (!row) notFound("That snippet");
  there(await db.Snippet.where({ id: row.id }).deleteFirst());
  await recordActivity(event, { actor: user.id, action: "deleted_snippet", entityType: "snippet", entityId: row.id, metadata: { name: row.name } });
  return { ok: true };
});
