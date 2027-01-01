import { createHash } from "node:crypto";
import { viewDocument, viewPolicy, viewScript } from "@flawtrail/plugin-kit/view/document";
import { readPackage } from "@flawtrail/plugin-kit/package";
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
  let page = plugin.package.views[name]!;
  if (plugin.package.manifest.application) {
    const version = await db.Plugin.where({ id: plugin.id, enabled: true }).include("version", v => v.select("file", "sha256")).first();
    const pkg = version?.version && readPackage(version.version.file);
    if (!pkg || pkg.hash !== version?.version?.sha256 || !pkg.package.application || pkg.package.manifest.id !== plugin.id || !pkg.package.manifest.views.some(v => v.id === name && v.place === view.place)) notFound("That screen");
    page = { html: "", ...pkg.package.application };
  }
  const sha256 = createHash("sha256").update(viewScript(page)).digest("base64");
  setResponseHeaders(event, { "content-type": "text/html; charset=utf-8", "content-security-policy": viewPolicy(sha256), "cache-control": "no-store", "referrer-policy": "no-referrer" });
  return viewDocument(page, view.title);
});
