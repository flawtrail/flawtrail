import type { PluginManifest } from "@flawtrail/plugin-kit";
import { iconSource } from "@flawtrail/plugin-kit/icon";
import { activePlugins } from "../../utils/plugins/active";
import { formatsOf } from "../../utils/plugins/files";
import { onTeam } from "../../utils/plugins/place";

// What plugins add to the pages of whoever is asking. Buttons, panels and
// widgets are checked again where they are used.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const team = onTeam(user);
  const visible = <T extends { audience: "team" | "everyone" }>(items: T[]) => items.filter((i) => team || i.audience === "everyone");
  const mayPress = { view: true, edit: can(user, "findings.write"), remediate: can(user, "findings.write") || can(user, "remediation.manage") };
  const changesAssets = inventoryMay(user).edit;
  const buttons = (m: PluginManifest) => m.actions.filter((a) => mayPress[a.who] || (changesAssets && a.places.includes("asset")));
  const manages = can(user, "plugins.manage");
  const imports = can(user, "imports.run");
  /** Where they add a format of their own, for a plugin that takes those. */
  const addsFormats = (m: PluginManifest) => (manages && m.importers.some((i) => i.formats) && m.views.find((v) => v.place === "settings")?.id) || "";
  /** What tells two formats apart that people have to choose between. */
  const columnsOf = (columns: string[]) => `A table with ${columns.slice(0, 4).join(", ")}${columns.length > 4 ? ` and ${columns.length - 4} more ${columns.length === 5 ? "column" : "columns"}` : ""}`;
  const plugins = await Promise.all((await activePlugins()).map(async (p) => ({ ...p, formats: imports ? await formatsOf(p) : [] })));
  return plugins
    .map(({ id, repository, agentTools, formats, package: { manifest: m, iconSvg } }) => ({
      id,
      repository,
      name: m.name,
      snapshots: (m.collections ?? []).flatMap(c => c.snapshot ? [{ ...c.snapshot, collection: c.id }] : []),
      icon: m.icon,
      // Only panels, widgets and menus show it, and this goes along with every page.
      iconImage: visible(m.panels).length || visible(m.widgets).length || buttons(m).some((a) => a.places.some((p) => p !== "palette")) ? iconSource(iconSvg) : "",
      drafts: m.permissions.includes("read:drafts"),
      actions: buttons(m),
      panels: visible(m.panels),
      widgets: visible(m.widgets).map(({ standard: _, ...w }) => w),
      views: visible(m.views).filter((v) => v.place !== "settings"),
      importers: imports
        ? m.importers.filter((i) => !i.gives).flatMap(({ detect: _, formats: made, ...i }) => (made ? formats.filter((f) => f.importer.id === i.id).map(({ format }) => ({ ...i, label: format!.label, accepts: columnsOf(format!.columns), tool: `plugin:${id}:${i.id}:${format!.id}` })) : [{ ...i, tool: `plugin:${id}:${i.id}` }]))
        : [],
      addsFormats: imports ? addsFormats(m) : "",
      exporters: m.exporters,
      checks: team ? m.checks : [],
      /** Agents can ask people for something with it. */
      asks: agentTools && m.tools.some((t) => t.level === "ask"),
    }))
    .filter((p) => [p.actions, p.panels, p.widgets, p.views, p.importers, p.exporters, p.checks, p.addsFormats].some((l) => l.length) || p.asks);
});
