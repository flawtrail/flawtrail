import { z } from "zod";
import { changePlugin, findPlugin, manifestOf } from "../../../utils/plugins/manage";

// Settings, secrets, and on or off.
const body = z.object({
  enabled: z.boolean().optional(),
  agentTools: z.boolean().optional(),
  settings: z.record(z.string().max(40), z.union([z.string().max(5000), z.number(), z.boolean(), z.null()])).optional(),
  secrets: z.record(z.string().max(40), z.string().max(5000).nullable()).optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const p = await findPlugin(param(event));
  if (!p) notFound("That plugin");
  const b = await readValid(event, body);
  const result = await changePlugin(p, b);
  await recordActivity(event, {
    actor: user,
    action: "changed_plugin",
    entityType: "plugin",
    entityId: p.id,
    // Names of what changed, never the values: a setting can be private too.
    metadata: { name: manifestOf(p).name, ...(b.enabled !== undefined && { enabled: b.enabled }), ...(b.agentTools !== undefined && { agentTools: b.agentTools }), changed: [...Object.keys(b.settings ?? {}), ...Object.keys(b.secrets ?? {})] },
  });
  return result;
});
