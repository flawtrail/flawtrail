import { z } from "zod";

// The organisation's rules for plugins.
const body = z.object({ enabled: z.boolean(), trust: z.enum(["official", "reviewed", "unreviewed"]), files: z.boolean(), repositories: z.boolean() }).partial();

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const b = await readValid(event, body);
  await orgSettings();
  await prisma.orgSettings.update({ where: { id: "org" }, data: { pluginsEnabled: b.enabled, pluginTrust: b.trust, pluginFiles: b.files, pluginRepositories: b.repositories } });
  // Nothing that waited should start when plugins come back on.
  if (b.enabled === false) await prisma.job.deleteMany({ where: { type: "plugin", status: "queued" } });
  await recordActivity(event, { actor: user, action: "updated_settings", entityType: "settings", entityId: "org", metadata: { changed: Object.keys(b).map((k) => `plugins.${k}`), ...b } });
  return { ok: true };
});
