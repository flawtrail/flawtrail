import { findPlugin, installedRow, removePlugin } from "../../../utils/plugins/manage";

// Remove a plugin with its settings, secrets and everything it stored.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const p = await findPlugin(param(event));
  if (!p) notFound("That plugin");
  const { name, version } = installedRow(p);
  await removePlugin(p.id);
  await recordActivity(event, { actor: user, action: "removed_plugin", entityType: "plugin", entityId: p.id, metadata: { name, version } });
  return { ok: true };
});
