import { z } from "zod";
import { refreshCatalog } from "../../utils/plugins/catalog";
import { there } from "@flawtrail/db";

// The organisation's rules for plugins.
const body = z.object({ enabled: z.boolean(), trust: z.enum(["official", "reviewed", "unreviewed"]), catalog: z.boolean(), files: z.boolean(), repositories: z.boolean() }).partial();

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  const b = await readValid(event, body);
  await orgSettings();
  there(await db.OrgSettings.where({ id: "org" }).updateFirst({ pluginsEnabled: b.enabled, pluginTrust: b.trust, pluginCatalog: b.catalog, pluginFiles: b.files, pluginRepositories: b.repositories }));
  // Nothing that waited should start when plugins come back on.
  if (b.enabled === false) await db.Job.where({ type: "plugin", status: "queued" }).deleteAndCount();
  if (b.catalog) await refreshCatalog();
  await recordActivity(event, { actor: user, action: "updated_settings", entityType: "settings", entityId: "org", metadata: { changed: Object.keys(b).map((k) => `plugins.${k}`), ...b } });
  return { ok: true };
});
