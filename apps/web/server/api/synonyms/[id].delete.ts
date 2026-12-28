import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const id = param(event);
  const old = await db.SynonymGroup.first({ id });
  if (!old) notFound("That group");
  there(await db.SynonymGroup.where({ id }).deleteFirst());
  await recordActivity(event, { actor: user, action: "updated_synonyms", entityType: "synonym", entityId: id, metadata: { removed: old.terms } });
  return { ok: true };
});
