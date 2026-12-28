import { count, json, there } from "@flawtrail/db";

// Save the whole definition. Renaming is refused once reports, findings or
// templates use it, because they refer to components by name.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "components.manage");
  const id = param(event);
  const before = await db.ComponentDefinition.first({ id });
  if (!before) notFound("That component");
  if (before.pluginId && (await count(db.Plugin.where({ id: before.pluginId })))) throw createError({ statusCode: 409, statusMessage: "This component comes with a plugin. Make a copy to change it." });
  const c = await validComponent(await readBody(event), id);
  if (c.name !== before.name && ((await componentUsage([before.name]))[before.name] ?? 0) > 0) {
    throw createError({ statusCode: 409, statusMessage: "Reports or findings use this component, so its name can't change. Change the label instead." });
  }
  const row = there(await db.ComponentDefinition.where({ id }).updateFirst({ ...c, args: json(c.args) }));
  await recordActivity(event, { actor: user.id, action: "updated_component", entityType: "component", entityId: id, metadata: { name: row.name, enabled: row.enabled } });
  return row;
});
