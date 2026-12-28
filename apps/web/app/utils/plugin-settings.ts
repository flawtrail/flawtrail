import type { InternalApi } from "nitropack/types";

export type PluginList = InternalApi["/api/plugins"]["get"];
export type InstalledPlugin = PluginList["installed"][number];
export type AvailablePlugin = PluginList["available"][number];
export type PluginDetail = InternalApi["/api/plugins/:id"]["get"];
export type PluginAbout = InternalApi["/api/plugins/inspect"]["post"];
/** What it asks for and says about itself, wherever it is from. */
export type PluginAsks = NonNullable<PluginDetail["about"]>;
export type PluginRunRow = InternalApi["/api/plugins/:id/runs"]["get"][number];
export type PluginSetting = PluginDetail["fields"][number];

/** What someone picked to install. */
export type PluginChoice = { source: "bundled" | "catalog" | "folder"; id: string; sha256: string } | { source: "repository"; repository: string; id: string; sha256: string } | { source: "file"; file: string };

/** How a plugin stands, in a word or two. */
export function pluginState(p: Pick<InstalledPlugin, "enabled" | "stopped" | "missing">, allOff = false): { label: string; tone: "success" | "danger" | "warning" | "neutral" } {
  if (p.stopped) return { label: "Stopped", tone: "danger" };
  if (p.missing.length) return { label: "Needs settings", tone: "warning" };
  if (!p.enabled) return { label: "Off", tone: "neutral" };
  return allOff ? { label: "Paused", tone: "neutral" } : { label: "On", tone: "success" };
}

export const PLUGIN_CATEGORIES: Record<string, string> = { tickets: "Tickets", messages: "Messages", scanners: "Scanners", bounty: "Bug bounty", export: "Export", intelligence: "Threat intelligence", tools: "Tools", other: "Other" };
/** An address as people say it: github.com/team/plugin. */
export const shortAddress = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
/** "the plugin Jira", or what everyone who uses it has to know. */
export const pluginOrigin = (p: { name: string; repository: string }) => (p.repository ? `the untrusted plugin ${p.name} (${shortAddress(p.repository)})` : `the plugin ${p.name}`);

/** Two plain columns say where data can go: hosts, or "{site}" as "the address in Site". */
export const hostWords = (host: string, fields: { key: string; label: string }[] = []) => {
  const key = /^\{(.+)\}$/.exec(host)?.[1];
  return key ? `the address you fill in under “${fields.find((f) => f.key === key)?.label ?? key}”` : host.startsWith("*.") ? `every host under ${host.slice(2)}` : host;
};
