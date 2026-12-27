import { z } from "zod";
import type { InstalledTrust } from "@flawtrail/plugin-kit/catalog";
import { fileProblem, openVersion } from "../../../utils/plugins/active";
import { withdrawnReason, type PluginSource } from "../../../utils/plugins/catalog";
import { approvalSchema } from "../../../utils/plugins/choice";
import { assertApproved, findPlugin, installPlugin } from "../../../utils/plugins/manage";

// Go back to a version that was in use before.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const id = param(event);
  const b = await readValid(event, z.object({ versionId: z.string().max(64), approved: approvalSchema }));
  const [p, v] = await Promise.all([findPlugin(id), prisma.pluginVersion.findFirst({ where: { id: b.versionId, pluginId: id } })]);
  if (!p || !v) notFound("That version");
  const pkg = openVersion(v);
  if (!pkg) throw createError({ statusCode: 409, statusMessage: fileProblem(v) });
  const reason = await withdrawnReason({ ...v, id });
  if (reason) throw createError({ statusCode: 409, statusMessage: `That version was withdrawn: ${reason}`.slice(0, 300) });
  assertApproved(pkg.manifest, b.approved);
  const { plugin, before, missing } = await installPlugin({ text: v.file, sha256: v.sha256, package: pkg, source: v.source as PluginSource, repository: v.repository, trust: v.trust as InstalledTrust }, user.id);
  await recordActivity(event, { actor: user, action: "updated_plugin", entityType: "plugin", entityId: id, metadata: { name: pkg.manifest.name, version: v.version, from: before, sha256: v.sha256, source: v.source, trust: v.trust } });
  return { enabled: plugin.enabled, missing };
});
