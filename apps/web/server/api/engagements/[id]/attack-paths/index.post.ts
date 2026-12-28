import { each } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { steps, ...path } = await readValid(event, attackPathInput);
  const rows = await stepRows(id, steps);
  const { paths, last } = await db.AttackPath.where({ engagementId: id }).aggregate((all) => ({ paths: all.count(), last: all.max("order") }));
  if (paths >= MAX_PATHS) throw createError({ statusCode: 409, statusMessage: `An engagement can have at most ${MAX_PATHS} attack paths.` });
  const created = await db.AttackPath.create({ ...path, engagementId: id, order: (last ?? -1) + 1, createdById: a.user.id, steps: each(rows) });
  await recordActivity(event, { actor: a.user, action: "changed_attack_paths", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: path.title, steps: rows.length } });
  return { id: created.id };
});
