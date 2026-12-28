import { z } from "zod";
import { openChoice } from "../../utils/plugins/catalog";
import { approvalSchema, choiceSchema } from "../../utils/plugins/choice";
import { assertApproved, installPlugin } from "../../utils/plugins/manage";

// Install a plugin, or put another version of it in use.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const { choice, approved, untrusted } = await readValid(event, z.object({ choice: choiceSchema, approved: approvalSchema, untrusted: z.boolean().default(false) }));
  const file = await openChoice(choice);
  if (file.trust === "untrusted" && !untrusted) throw createError({ statusCode: 409, statusMessage: "This plugin is from an untrusted repository. Confirm that you want to install it." });
  const m = file.package.manifest;
  assertApproved(m, approved);
  const { plugin, before, missing } = await installPlugin(file, user.id);
  await recordActivity(event, {
    actor: user,
    action: before ? "updated_plugin" : "installed_plugin",
    entityType: "plugin",
    entityId: m.id,
    metadata: { name: m.name, version: m.version, ...(before && { from: before }), sha256: file.sha256, source: file.source, ...(file.repository && { repository: file.repository }), trust: file.trust, permissions: m.permissions, hosts: m.hosts },
  });
  return { id: m.id, enabled: plugin.enabled, missing };
});
