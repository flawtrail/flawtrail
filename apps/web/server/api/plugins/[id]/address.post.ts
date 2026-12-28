import { findPlugin, manifestOf, newHookToken } from "../../../utils/plugins/manage";
import { there } from "@flawtrail/db";

// New addresses for incoming calls, for when somebody got hold of one. The old
// ones stop working at once.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const p = await findPlugin(param(event));
  if (!p) notFound("That plugin");
  there(await db.Plugin.where({ id: p.id }).updateFirst({ hookToken: newHookToken() }));
  await recordActivity(event, { actor: user, action: "renewed_plugin_address", entityType: "plugin", entityId: p.id, metadata: { name: manifestOf(p).name } });
  return { ok: true };
});
