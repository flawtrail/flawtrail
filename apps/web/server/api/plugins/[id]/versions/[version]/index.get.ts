import { fileProblem, openVersion } from "../../../../../utils/plugins/active";
import { describePlugin, findPlugin, newlyAsked, storedImages } from "../../../../../utils/plugins/manage";

// What an earlier version asks for, before someone goes back to it.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const id = param(event);
  const [p, v] = await Promise.all([findPlugin(id), prisma.pluginVersion.findFirst({ where: { id: param(event, "version"), pluginId: id } })]);
  if (!p || !v) notFound("That version");
  const pkg = openVersion(v);
  if (!pkg) throw createError({ statusCode: 409, statusMessage: fileProblem(v) });
  return { ...describePlugin(pkg, v.sha256, storedImages(id, v.id, pkg.images)), source: v.source, repository: v.repository, trust: v.trust, replaces: p.version?.version ?? null, fresh: newlyAsked(pkg.manifest, (p.version && openVersion(p.version)?.manifest) || null) };
});
