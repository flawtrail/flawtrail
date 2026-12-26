export default defineEventHandler(async (event) => {
  await requireLibraryRead(event);
  const rows = await prisma.componentDefinition.findMany({ orderBy: { label: "asc" } });
  const [usage, plugins] = await Promise.all([componentUsage(rows.map((r) => r.name)), pluginNames(rows)]);
  return rows.map(({ pluginId, ...r }) => ({ ...r, plugin: plugins.get(pluginId ?? "") ?? null, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), usedIn: usage[r.name] ?? 0 }));
});
