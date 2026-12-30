import { z } from "zod";
import { activePlugin } from "../../../../../utils/plugins/active";
import { openPlace, placeInput } from "../../../../../utils/plugins/place";

const id = z.string().min(1).max(64).nullish();
const body = z.object({ engagementId: id, findingId: id, file: z.string().trim().min(1).max(120) });

/** A plugin's screen gives somebody a file. It makes that in their browser, which says so here first, or nobody would know that it left. */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const plugin = await activePlugin(param(event));
  const name = param(event, "view");
  const view = plugin?.package.manifest.views.find((v) => v.id === name);
  if (!plugin || !view || (view.place === "settings" && !can(user, "plugins.manage"))) throw sayError(404, "missing.this");
  const { file, ...at } = await readValid(event, body);
  const { engagementId, findingId } = placeInput(await openPlace(user, at));
  const { manifest } = plugin.package;
  await recordActivity(event, { actor: user, action: "used_plugin", entityType: findingId ? "finding" : engagementId ? "engagement" : "plugin", entityId: findingId ?? engagementId ?? plugin.id, engagementId, findingId, metadata: { plugin: plugin.id, name: manifest.name, used: view.title, file } });
  return { ok: true };
});
