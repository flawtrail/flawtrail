// Stop getting plugins from a repository. The ones that are installed stay.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const id = param(event, "repository");
  const r = await db.PluginRepository.where({ id }).select("url").first();
  if (!r) notFound("That repository");
  await db.PluginRepository.where({ id }).deleteAndCount();
  await recordActivity(event, { actor: user, action: "removed_plugin_repository", entityType: "plugin", entityId: id, metadata: { name: r.url } });
  return { ok: true };
});
