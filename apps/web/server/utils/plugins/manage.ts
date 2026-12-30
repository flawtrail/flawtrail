import { randomBytes } from "node:crypto";
import { PLUGIN_ROLE } from "@flawtrail/core";
import { and, holds, type Row, there, json } from "@flawtrail/db";
import { PLUGIN_EVENTS, PLUGIN_PERMISSIONS, SettingError, everyMs, isSecret, keySettings, missingSettings, readSecret, readSettings, secretHosts, toolName, type PluginManifest, type SettingValues, type ToolLevel } from "@flawtrail/plugin-kit";
import { iconSource } from "@flawtrail/plugin-kit/icon";
import { fileProblem, openVersion } from "./active";
import { publicOrigin } from "./calls";
import { withdrawnReason, type PluginFile } from "./catalog";
import { fromEnvironment, withEnvironment } from "./environment";
import { connectInventory, disconnectInventory } from "./inventory";
import { keysFor, lockKeys } from "./keys";

// Installing, updating, setting up and removing plugins.

const VERSIONS_KEPT = 10;
const http = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300) });
const settingHttp = (e: unknown): never => {
  if (e instanceof SettingError) throw createError({ statusCode: 400, statusMessage: e.message, data: { setting: e.key } });
  throw e;
};

export type Installed = Row<"Plugin"> & { version: Row<"PluginVersion"> | null };
export const findPlugin = (id: string): Promise<Installed | null> => db.Plugin.where({ id }).include("version").first();

// ── What people read before they say yes ──

export interface Description {
  id: string;
  name: string;
  version: string;
  description: string;
  publisher: string;
  license: string;
  homepage: string;
  /** Where its code can be read. */
  code: string;
  icon: string;
  iconImage: string;
  readme: string;
  /** Where the browser finds each picture of the README. */
  images: Record<string, string>;
  sha256: string;
  permissions: { key: string; label: string }[];
  hosts: string[];
  /** Names for the {settings} among the hosts. */
  settings: { key: string; label: string }[];
  /** Where each secret is sent. */
  secrets: { label: string; hosts: string[] }[];
  /** Keys that Flawtrail makes and uses for it. */
  keys: string[];
  events: string[];
  schedules: { label: string; every: string }[];
  hooks: string[];
  /** What AI agents can do with it. */
  tools: { key: string; name: string; title: string; description: string; level: ToolLevel }[];
  /** Where it shows up, in words. */
  adds: string[];
  /** It has a screen, whose script runs in people's browsers. */
  screens: boolean;
}

/** What somebody allows is a tool at a level: one that later wants to do more is a new one. */
const toolKey = (t: PluginManifest["tools"][number]) => `${t.level}:${t.id}`;

const named = (what: string, items: { label?: string; title?: string }[]) => (items.length ? [`${what}: ${[...new Set(items.map((i) => i.label ?? i.title))].join(", ")}`] : []);

export function describePlugin(pkg: { manifest: PluginManifest; readme: string; iconSvg?: string }, sha256: string, images: Record<string, string>): Description {
  const m = pkg.manifest;
  return {
    id: m.id,
    name: m.name,
    version: m.version,
    description: m.description,
    publisher: m.publisher,
    license: m.license,
    homepage: m.homepage ?? "",
    code: m.source ?? "",
    icon: m.icon,
    iconImage: iconSource(pkg.iconSvg),
    readme: pkg.readme,
    images,
    sha256,
    permissions: m.permissions.map((key) => ({ key, label: PLUGIN_PERMISSIONS[key] })),
    hosts: m.hosts,
    settings: m.settings.map(({ key, label }) => ({ key, label })),
    secrets: m.settings.filter(isSecret).map((s) => ({ label: s.label, hosts: [...secretHosts(m, s.key)] })),
    keys: keySettings(m).map((s) => s.label),
    events: m.events.map((e) => PLUGIN_EVENTS[e].label),
    schedules: m.schedules.map((s) => ({ label: s.label, every: s.every })),
    hooks: m.hooks.map((h) => h.label),
    tools: m.tools.map((t) => ({ key: toolKey(t), name: toolName(m.id, t.id), title: t.title, description: t.description, level: t.level })),
    adds: [...named("Buttons", m.actions), ...named("Panels", m.panels), ...named("Widgets", m.widgets), ...named("Screens", m.views), ...named("Scan imports", m.importers), ...named("Exports", m.exporters), ...named("Checks", m.checks), ...named("Report components", m.components), ...named("On findings in reports", m.report)],
    screens: m.views.length > 0,
  };
}

/** The pictures of a version that is installed. */
export const storedImages = (id: string, versionId: string, paths: string[]) => Object.fromEntries(paths.map((path) => [path, `/api/plugins/${id}/versions/${versionId}/images/${path}`]));

/** What an update asks for that the version in use didn't. */
export function newlyAsked(next: PluginManifest, before: PluginManifest | null) {
  return { permissions: next.permissions.filter((p) => !before?.permissions.includes(p)), hosts: next.hosts.filter((h) => !before?.hosts.includes(h)), tools: next.tools.map(toolKey).filter((k) => !before?.tools.some((t) => toolKey(t) === k)) };
}

// ── Secrets stay with the hosts they were typed for ──

/** The addresses a secret may go to, with the ones from settings filled in. */
const targets = (m: PluginManifest, settings: SettingValues, key: string) =>
  secretHosts(m, key).map((h) => {
    const setting = /^\{(.+)\}$/.exec(h)?.[1];
    return setting ? (URL.parse(String(settings[setting] ?? ""))?.origin ?? h) : h;
  });

/** Secrets that would now go somewhere they didn't before. Those have to be typed again. */
function movedSecrets(before: { manifest: PluginManifest; settings: SettingValues }, after: { manifest: PluginManifest; settings: SettingValues }, keys: string[]): string[] {
  return keys.filter((key) => {
    const old = new Set(targets(before.manifest, before.settings, key));
    // One that is never sent, such as for checking a signature, can't go anywhere new.
    return targets(after.manifest, after.settings, key).some((t) => !old.has(t));
  });
}

/** What is still empty, also in the server's environment. */
function stillEmpty(m: PluginManifest, settings: SettingValues, secrets: object, version: { source: string; trust: string } | null): string[] {
  const env = fromEnvironment(m, version);
  return missingSettings(m, withEnvironment(settings, env), [...Object.keys(secrets), ...Object.keys(env.secrets)]);
}

// ── Install and update ──

/** Everything with a table of its own that follows from the manifest and whether the plugin is on. */
async function follow(id: string, m: PluginManifest, enabled: boolean): Promise<void> {
  const wanted = m.schedules.map((s) => ({ name: s.id, everyMs: everyMs(s.every) }));
  await db.PluginSchedule.where((p) => and(p.pluginId.eq(id), p.name.notIn(wanted.map((w) => w.name)))).deleteAndCount();
  for (const { name, everyMs: every } of wanted) {
    // The first turn comes soon after installing; a shorter pace takes effect at once.
    const soon = new Date(Date.now() + 60_000);
    const known = await db.PluginSchedule.first({ pluginId: id, name });
    if (!known) await db.PluginSchedule.create({ pluginId: id, name, everyMs: every, nextRunAt: soon });
    else if (known.everyMs !== every) there(await db.PluginSchedule.where({ pluginId: id, name }).updateFirst({ everyMs: every, nextRunAt: soon }));
  }
  await db.ComponentDefinition.where((co) => and(co.pluginId.eq(id), co.name.in(m.components.map((c) => c.name)))).updateAndCount({ enabled });
}

/** The plugin's report components, checked like the ones people make. */
async function readComponents(m: PluginManifest) {
  const own = await db.ComponentDefinition.where({ pluginId: m.id }).select("id", "name").all();
  return Promise.all(
    m.components.map(async (c) => {
      const { enabled: _, ...valid } = await validComponent(c, own.find((o) => o.name === c.name)?.id ?? null);
      return { ...valid, args: valid.args as object[] };
    }),
  );
}

/** Components a plugin no longer has. The ones reports use stay, but can't be inserted any more. */
async function dropComponents(pluginId: string, keep: string[]): Promise<void> {
  const gone = await db.ComponentDefinition.where((c) => and(c.pluginId.eq(pluginId), c.name.notIn(keep))).select("id", "name").all();
  const usage = await componentUsage(gone.map((c) => c.name));
  for (const c of gone) {
    if (usage[c.name]) there(await db.ComponentDefinition.where({ id: c.id }).updateFirst({ enabled: false }));
    else there(await db.ComponentDefinition.where({ id: c.id }).deleteFirst());
  }
}

/** The account a plugin's own work is recorded under. It stays after the plugin is gone, so the history keeps its names. */
async function accountFor(m: PluginManifest): Promise<string> {
  const role = await db.Role.upsert({ create: { key: PLUGIN_ROLE, name: "Plugin", description: "Accounts of plugins. Nobody signs in with it.", permissions: [], builtIn: true }, update: {}, conflictOn: ["key"] });
  const email = `plugin+${m.id}@plugins.invalid`;
  // Never active: it can't sign in or hold a token.
  const { id } = await db.User.upsert({ create: { email, name: m.name, kind: "plugin", roleId: role.id, isActive: false }, update: { name: m.name }, conflictOn: ["email"] });
  return id;
}

/** Puts this file in use, for the first time or in place of another version. */
export async function installPlugin(file: Omit<PluginFile, "package"> & { package: { manifest: PluginManifest } }, byId: string): Promise<{ plugin: Installed; before: string | null; missing: string[] }> {
  const m = file.package.manifest;
  const existing = await findPlugin(m.id);
  const old = existing?.version ? openVersion(existing.version) : null;
  const components = await readComponents(m);
  const accountId = await accountFor(m);

  let settings: SettingValues;
  try {
    settings = readSettings(m, {}, (existing?.settings ?? {}) as SettingValues);
  } catch (e) {
    return settingHttp(e);
  }
  const secrets = Object.fromEntries(Object.entries((existing?.secrets ?? {}) as Record<string, string>).filter(([k]) => m.settings.some((s) => s.key === k && isSecret(s))));
  if (existing) for (const key of movedSecrets({ manifest: old?.manifest ?? { ...m, hosts: [], settings: [] }, settings: existing.settings as SettingValues }, { manifest: m, settings }, Object.keys(secrets))) delete secrets[key];
  const missing = stillEmpty(m, settings, secrets, file);
  // On from the start when there is nothing to fill in. An update doesn't turn on what someone turned off.
  const enabled = !missing.length && (existing ? existing.enabled || !!existing.stopped : true);
  const stopped = missing.length && existing?.enabled ? `Enter ${missing.join(", ")} to turn it on again.` : "";

  const plugin = await db.transaction(async (tx) => {
    const keys = await keysFor(m, await lockKeys(tx, m.id));
    const data = { enabled, stopped, settings, secrets, keys, events: m.events, reportKeys: m.report.map((r) => r.key), accountId };
    await tx.Plugin.upsert({ create: { id: m.id, ...data, hookToken: newHookToken(), installedById: byId }, update: data, conflictOn: ["id"] });
    const from = { source: file.source, repository: file.repository, trust: file.trust, installedById: byId };
    const version = await tx.PluginVersion.upsert({
      create: { pluginId: m.id, version: m.version, sha256: file.sha256, file: file.text, ...from },
      update: { ...from, createdAt: new Date() },
      conflictOn: ["pluginId", "sha256"],
    });
    for (const c of components) {
      const component = { ...c, args: json(c.args), pluginId: m.id };
      await tx.ComponentDefinition.upsert({ create: { ...component, enabled }, update: component, conflictOn: ["name"] });
    }
    return there(await tx.Plugin.where({ id: m.id }).include("version").updateFirst({ versionId: version.id }));
  });
  await follow(m.id, m, enabled);
  await connectInventory(m, !existing);
  await dropComponents(m.id, m.components.map((c) => c.name));
  const old10 = await db.PluginVersion.where((p) => and(p.pluginId.eq(m.id), p.id.neq(plugin.versionId!))).orderBy((p) => p.createdAt.desc()).offset(VERSIONS_KEPT - 1).select("id").all();
  if (old10.length) await db.PluginVersion.where((p) => p.id.in(old10.map((v) => v.id))).deleteAndCount();
  return { plugin, before: existing?.version?.version ?? null, missing };
}

/** What someone ticked has to be exactly what the file asks for: they may have read another version. */
export function assertApproved(m: PluginManifest, approved: { permissions: string[]; hosts: string[]; tools: string[] }): void {
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
  if (!same(m.permissions, approved.permissions) || !same(m.hosts, approved.hosts) || !same(m.tools.map(toolKey), approved.tools)) throw http(409, "The plugin's permissions have changed since you approved them. Review it again.");
}

/** The version in use, or 409 when its file can't be read any more. */
export function manifestOf(p: Installed): PluginManifest {
  if (!p.version) throw http(409, "The plugin's file is missing. Install it again.");
  const pkg = openVersion(p.version);
  if (!pkg) throw http(409, fileProblem(p.version));
  return pkg.manifest;
}

export interface PluginChange {
  enabled?: boolean;
  /** Whether AI agents may use its tools. */
  agentTools?: boolean;
  settings?: Record<string, unknown>;
  /** null or "" removes one. */
  secrets?: Record<string, string | null>;
}

/** Saves settings and turns a plugin on or off. */
export async function changePlugin(p: Installed, change: PluginChange): Promise<{ cleared: string[] }> {
  const m = manifestOf(p);
  const before = p.settings as SettingValues;
  const secrets = { ...(p.secrets as Record<string, string>) };
  let settings = before;
  const cleared: string[] = [];
  try {
    if (change.settings) settings = readSettings(m, change.settings, before);
    for (const key of movedSecrets({ manifest: m, settings: before }, { manifest: m, settings }, Object.keys(secrets))) {
      delete secrets[key];
      if (!change.secrets?.[key]) cleared.push(m.settings.find((s) => s.key === key)!.label);
    }
    for (const [key, raw] of Object.entries(change.secrets ?? {})) {
      const value = readSecret(m, settings, key, raw ?? "");
      if (value) secrets[key] = encryptSecret(value);
      else delete secrets[key];
    }
  } catch (e) {
    return settingHttp(e);
  }
  const missing = stillEmpty(m, settings, secrets, p.version);
  if (change.enabled) {
    if (missing.length) throw http(409, `Enter ${missing.join(", ")} first.`);
    const reason = await withdrawnReason({ ...p.version!, id: p.id });
    if (reason) throw http(409, `This version was withdrawn: ${reason}`);
  }
  const enabled = change.enabled ?? (p.enabled && !missing.length);
  const stopped = change.enabled !== undefined ? "" : p.enabled && missing.length ? `Enter ${missing.join(", ")} to turn it on again.` : p.stopped;
  there(await db.Plugin.where({ id: p.id }).updateFirst({ settings, secrets, enabled, stopped, agentTools: change.agentTools }));
  await follow(p.id, m, enabled);
  if (!enabled) await dropJobs(p.id);
  return { cleared };
}

const dropJobs = (id: string) => db.Job.where((j) => and(j.type.eq("plugin"), j.status.eq("queued"), holds(j.payload, { pluginId: id }))).deleteAndCount();

/** Takes a plugin away with everything it stored. What it wrote in findings, comments and notes stays. */
export async function removePlugin(id: string): Promise<void> {
  there(await db.Plugin.where({ id }).updateFirst({ enabled: false }));
  await dropJobs(id);
  await disconnectInventory(id);
  await dropComponents(id, []);
  there(await db.Plugin.where({ id }).deleteFirst());
}

/** The secret part of the addresses others call a plugin at. */
export const newHookToken = () => randomBytes(24).toString("base64url");

export const hookAddress = (p: Pick<Row<"Plugin">, "id" | "hookToken">, hook: string) => `${publicOrigin()}/api/plugins/hooks/${p.id}/${hook}/${p.hookToken}`;

/** One installed plugin for Settings. Which secrets are set, never what they are. */
export function installedRow(p: Installed) {
  const pkg = p.version && openVersion(p.version);
  const m = pkg?.manifest;
  return {
    id: p.id,
    name: m?.name ?? p.id,
    description: m?.description ?? "",
    publisher: m?.publisher ?? "",
    icon: m?.icon ?? "blocks",
    iconImage: iconSource(pkg?.iconSvg),
    category: m?.category ?? "other",
    version: p.version?.version ?? "",
    sha256: p.version?.sha256 ?? "",
    source: p.version?.source ?? "",
    repository: p.version?.repository ?? "",
    trust: p.version?.trust ?? "",
    enabled: p.enabled,
    agentTools: p.agentTools,
    stopped: p.stopped,
    missing: m ? stillEmpty(m, p.settings as SettingValues, p.secrets as object, p.version) : [],
  };
}

