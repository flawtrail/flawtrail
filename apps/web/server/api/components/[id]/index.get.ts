export default defineEventHandler(async (event) => {
  await requireLibraryRead(event);
  const row = await prisma.componentDefinition.findUnique({ where: { id: param(event) } });
  if (!row) notFound("That component");
  const [usage, plugins] = await Promise.all([componentUsage([row.name]), pluginNames([row])]);
  const { pluginId, ...component } = row;
  return { ...component, plugin: plugins.get(pluginId ?? "") ?? null, usedIn: usage[row.name] ?? 0 };
});
