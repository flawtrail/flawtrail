import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const role = await db.Role.where({ id: param(event) }).include("users", (u) => u.count()).first();
  if (!role) notFound("That role");
  if (role.builtIn) throw createError({ statusCode: 409, statusMessage: "Built-in roles can't be deleted." });
  if (role.users) throw createError({ statusCode: 409, statusMessage: "Move everyone to another role first." });
  there(await db.Role.where({ id: role.id }).deleteFirst());
  await recordActivity(event, { actor, action: "deleted_role", entityType: "role", entityId: role.id, metadata: { name: role.name } });
  return { ok: true };
});
