import { z } from "zod";
import { activePlugin } from "../../../utils/plugins/active";
import { buildExport } from "../../../utils/plugins/files";
import { openPlace } from "../../../utils/plugins/place";
import { pluginHttpError, runPlugin } from "../../../utils/plugins/run";

// Export an engagement with a plugin. It holds what this person can see here.
const body = z.object({ plugin: z.string().max(40), exporter: z.string().max(40) });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const id = param(event);
  const b = await readValid(event, body);
  const place = await openPlace(user, { engagementId: id });
  const plugin = await activePlugin(b.plugin);
  const exporter = plugin?.package.manifest.exporters.find((e) => e.id === b.exporter);
  if (!plugin || !exporter) notFound("That export");
  await throttle(event, `plugin-export:${user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 });
  const file = await runPlugin(plugin, { kind: "exporter", name: exporter.id, input: { engagementId: id }, person: user, event })
    .then((r) => buildExport(plugin, place, r))
    .catch((e) => pluginHttpError(plugin, e));
  const { manifest } = plugin.package;
  await recordActivity(event, { actor: user, action: "used_plugin", entityType: "engagement", entityId: id, engagementId: id, metadata: { plugin: plugin.id, name: manifest.name, used: exporter.label, file: file.name } });
  setResponseHeaders(event, {
    "content-type": file.type,
    "content-disposition": contentDisposition(file.name),
    "cache-control": "no-store",
  });
  return file.data;
});
