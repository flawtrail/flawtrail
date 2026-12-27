import { createHash } from "node:crypto";
import { viewDocument, viewPolicy, viewScript } from "@flawtrail/plugin-kit/view/document";
import { activePlugin } from "../../../../utils/plugins/active";

// The page inside a plugin screen's frame. It has no origin of its own, so it
// can't reach Flawtrail's cookies or API; what it needs it asks the page around
// it (app/components/plugin/PluginView.vue).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const plugin = await activePlugin(param(event));
  const name = param(event, "view");
  const view = plugin?.package.manifest.views.find((v) => v.id === name);
  if (!plugin || !view || (view.place === "settings" && !can(user, "plugins.manage"))) notFound("That screen");
  const page = plugin.package.views[name]!;
  const sha256 = createHash("sha256").update(viewScript(page)).digest("base64");
  setResponseHeaders(event, { "content-type": "text/html; charset=utf-8", "content-security-policy": viewPolicy(sha256), "cache-control": "no-store", "referrer-policy": "no-referrer" });
  return viewDocument(page, view.title);
});
