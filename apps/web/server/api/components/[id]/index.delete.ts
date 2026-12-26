export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "components.manage");
  const row = await prisma.componentDefinition.findUnique({ where: { id: param(event) } });
  if (!row) notFound("That component");
  if (row.pluginId && (await prisma.plugin.count({ where: { id: row.pluginId } }))) throw createError({ statusCode: 409, statusMessage: "This component comes with a plugin. Make a copy to change it." });
  const used = (await componentUsage([row.name]))[row.name] ?? 0;
  if (used) throw createError({ statusCode: 409, statusMessage: `This component is used in ${plural(used, "place")} (report sections, delivered reports, findings or templates). Turn it off instead, so it can't be inserted any more.` });
  await prisma.componentDefinition.delete({ where: { id: row.id } });
  await recordActivity(event, { actor: user.id, action: "deleted_component", entityType: "component", entityId: row.id, metadata: { name: row.name } });
  return { ok: true };
});
