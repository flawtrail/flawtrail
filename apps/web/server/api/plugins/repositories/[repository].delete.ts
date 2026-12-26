// Stop getting plugins from a repository. The ones that are installed stay.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const id = param(event, "repository");
  const r = await prisma.pluginRepository.findUnique({ where: { id }, select: { url: true } });
  if (!r) notFound("That repository");
  await prisma.pluginRepository.deleteMany({ where: { id } });
  await recordActivity(event, { actor: user, action: "removed_plugin_repository", entityType: "plugin", entityId: id, metadata: { name: r.url } });
  return { ok: true };
});
