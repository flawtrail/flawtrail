import { hashOf, readPackage, type PluginPackage } from "@flawtrail/plugin-kit/package";
import type { SettingValues } from "@flawtrail/plugin-kit";
import type { Prisma } from "@flawtrail/db";

// Installed plugins as the rest of the server uses them. The stored file is
// checked against the hash someone approved every time it is read from the
// database, so a file changed behind Flawtrail's back never runs.

/** A plugin's file, kept at hand. Of its pictures only the paths: they are large, and only its page in Settings shows them. */
export type OpenPlugin = Omit<PluginPackage, "images"> & { images: string[] };

export interface ActivePlugin {
  id: string;
  /** The address of the untrusted repository it is from, or "". */
  repository: string;
  accountId: string;
  /** Whether AI agents may use its tools. */
  agentTools: boolean;
  settings: SettingValues;
  /** Encrypted, by key. */
  secrets: Record<string, string>;
  /** The same of the settings that hold keys. */
  keys: Record<string, string>;
  package: OpenPlugin;
}

const parsed = new Map<string, OpenPlugin>();
const KEEP = 60;

/** The parsed file of a version, or null when it isn't what was approved. */
export function openVersion(v: { sha256: string; file: string }): OpenPlugin | null {
  const known = parsed.get(v.sha256);
  if (known) return known;
  let read: ReturnType<typeof readPackage>;
  try {
    read = readPackage(v.file);
  } catch {
    return null;
  }
  if (read.hash !== v.sha256) return null;
  if (parsed.size >= KEEP) parsed.delete(parsed.keys().next().value!);
  const plugin = { ...read.package, images: Object.keys(read.package.images) };
  parsed.set(v.sha256, plugin);
  return plugin;
}

/** Why the file of a version can't be used. It was only tampered with when its contents aren't the approved ones. */
export const fileProblem = (v: { sha256: string; file: string }) =>
  hashOf(v.file) === v.sha256 ? "It was built for another version of Flawtrail." : "Its file has changed since it was approved. Install it again.";

/** Turns a plugin off for a reason people see in Settings. */
export async function stopPlugin(id: string, reason: string): Promise<void> {
  const { count } = await prisma.plugin.updateMany({ where: { id, stopped: "" }, data: { enabled: false, stopped: reason } });
  if (!count) return;
  await prisma.job.deleteMany({ where: { type: "plugin", status: "queued", payload: { path: ["pluginId"], equals: id } } });
  await recordActivity(null, { actor: null, action: "stopped_plugin", entityType: "plugin", entityId: id, metadata: { name: id, reason } });
}

const include = { version: { select: { sha256: true, repository: true } } } satisfies Prisma.PluginInclude;
type Row = Prisma.PluginGetPayload<{ include: typeof include }>;

async function activate(row: Row): Promise<ActivePlugin | null> {
  if (!row.version) return null;
  // Files can be megabytes; they are only fetched the first time.
  const file = parsed.has(row.version.sha256) ? "" : (await prisma.pluginVersion.findUnique({ where: { id: row.versionId! }, select: { file: true } }))?.file ?? "";
  const pkg = openVersion({ sha256: row.version.sha256, file });
  if (!pkg) {
    await stopPlugin(row.id, fileProblem({ sha256: row.version.sha256, file }));
    return null;
  }
  return { id: row.id, repository: row.version.repository, accountId: row.accountId, agentTools: row.agentTools, settings: row.settings as SettingValues, secrets: row.secrets as Record<string, string>, keys: row.keys as Record<string, string>, package: pkg };
}

/** Plugins that are on. None while the master switch is off. */
export async function activePlugins(): Promise<ActivePlugin[]> {
  const rows = await prisma.plugin.findMany({ where: { enabled: true }, include, orderBy: { id: "asc" } });
  if (!rows.length || !(await orgSettings()).pluginsEnabled) return [];
  return (await Promise.all(rows.map(activate))).filter((p) => p !== null);
}

export async function activePlugin(id: string): Promise<ActivePlugin | null> {
  const row = await prisma.plugin.findUnique({ where: { id, enabled: true }, include });
  if (!row || !(await orgSettings()).pluginsEnabled) return null;
  return activate(row);
}
