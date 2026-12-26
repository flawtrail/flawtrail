import { iconSource } from "@flawtrail/plugin-kit/icon";
import { activePlugins } from "../../utils/plugins/active";
import { onTeam } from "../../utils/plugins/place";

// What plugins add to the pages of whoever is asking. Buttons, panels and
// widgets are checked again where they are used.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const team = onTeam(user);
  const visible = <T extends { audience: "team" | "everyone" }>(items: T[]) => items.filter((i) => team || i.audience === "everyone");
  const mayPress = { view: true, edit: can(user, "findings.write"), remediate: can(user, "findings.write") || can(user, "remediation.manage") };
  return (await activePlugins())
    .map(({ id, repository, agentTools, package: { manifest: m, iconSvg } }) => ({
      id,
      repository,
      name: m.name,
      icon: m.icon,
      // Only panels and widgets show it, and this goes along with every page.
      iconImage: visible(m.panels).length || visible(m.widgets).length ? iconSource(iconSvg) : "",
      drafts: m.permissions.includes("read:drafts"),
      actions: m.actions.filter((a) => mayPress[a.who]),
      panels: visible(m.panels),
      widgets: visible(m.widgets).map(({ standard: _, ...w }) => w),
      views: visible(m.views),
      importers: can(user, "imports.run") ? m.importers.map(({ detect: _, ...i }) => ({ ...i, tool: `plugin:${id}:${i.id}` })) : [],
      exporters: m.exporters,
      checks: team ? m.checks : [],
      /** Agents can ask people for something with it. */
      asks: agentTools && m.tools.some((t) => t.level === "ask"),
    }))
    .filter((p) => [p.actions, p.panels, p.widgets, p.views, p.importers, p.exporters, p.checks].some((l) => l.length) || p.asks);
});
