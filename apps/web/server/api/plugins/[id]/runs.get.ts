// The latest runs of a plugin, for finding out why something didn't happen.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const rows = await prisma.pluginRun.findMany({ where: { pluginId: param(event) }, orderBy: { createdAt: "desc" }, take: 50 });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => r.personId ?? []))] } }, select: { id: true, name: true } });
  const names = new Map(people.map((p) => [p.id, p.name]));
  return rows.map(({ personId, pluginId: _, ...r }) => ({ ...r, log: r.log as { level: string; message: string }[], person: personId ? (names.get(personId) ?? null) : null, createdAt: r.createdAt.toISOString() }));
});
