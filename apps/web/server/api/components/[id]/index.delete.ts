import { count, there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "components.manage");
  const row = await db.ComponentDefinition.first({ id: param(event) });
  if (!row) notFound("That component");
  if (row.pluginId && (await count(db.Plugin.where({ id: row.pluginId })))) throw createError({ statusCode: 409, statusMessage: "This component comes with a plugin. Make a copy to change it." });
  const used = (await componentUsage([row.name]))[row.name] ?? 0;
  if (used) throw createError({ statusCode: 409, statusMessage: `This component is used in ${plural(used, "place")} (report sections, delivered reports, findings or templates). Turn it off instead to hide it from the picker.` });
  there(await db.ComponentDefinition.where({ id: row.id }).deleteFirst());
  await recordActivity(event, { actor: user.id, action: "deleted_component", entityType: "component", entityId: row.id, metadata: { name: row.name } });
  return { ok: true };
});
