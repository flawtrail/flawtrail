// The latest runs of a plugin, for finding out why something didn't happen.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const rows = await db.PluginRun.where({ pluginId: param(event) }).orderBy((p) => p.createdAt.desc()).limit(50).all();
  const people = await db.User.where((u) => u.id.in([...new Set(rows.flatMap((r) => r.personId ?? []))])).select("id", "name").all();
  const names = new Map(people.map((p) => [p.id, p.name]));
  return rows.map(({ personId, pluginId: _, ...r }) => ({ ...r, log: r.log as { level: string; message: string }[], person: personId ? (names.get(personId) ?? null) : null, createdAt: r.createdAt.toISOString() }));
});
