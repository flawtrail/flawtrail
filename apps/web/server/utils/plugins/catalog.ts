import { CatalogError, MAX_CATALOG_BYTES, TRUST_LEVELS, isExpired, openCatalog, type Catalog, type InstalledTrust, type Trust } from "@flawtrail/plugin-kit/catalog";
import { iconSource } from "@flawtrail/plugin-kit/icon";
import { MAX_PACKAGE_BYTES, PackageError, hashOf, readPackage, type PluginPackage } from "@flawtrail/plugin-kit/package";
import { OutboundError, requestOutbound, type OrgSettings } from "@flawtrail/db";
import { compareVersions, type PluginManifest } from "@flawtrail/plugin-kit";
import { stopPlugin } from "./active";
import { folderPlugins } from "./folder";
import { readRepositoryPlugin, refreshRepositories, repositories, repositoryProblem } from "./repositories";

// Where plugins come from:
//
//   bundled     the official ones, shipped inside this server. As trustworthy
//               as Flawtrail, because they are Flawtrail.
//   catalog     a signed list on the internet (PLUGIN_CATALOG_URL). Flawtrail only
//               believes it when one of PLUGIN_CATALOG_KEYS signed it, and only
//               runs the exact files it names.
//   file        chosen by an administrator, when the organisation allows it.
//   folder      on this server (folder.ts), under the same rule as files.
//   repository  a git repository someone added (repositories.ts). Untrusted.

export type PluginSource = "bundled" | "catalog" | "file" | "folder" | "repository";

export interface OfferedVersion {
  version: string;
  sha256: string;
  trust: InstalledTrust;
  source: Exclude<PluginSource, "file">;
  published: string | null;
  notes: string;
  /** Why it can't be installed, or "". */
  refused: string;
}
export interface Offer {
  id: string;
  name: string;
  description: string;
  publisher: string;
  icon: string;
  /** Its own icon for <img>, or "". */
  iconImage: string;
  category: string;
  license: string;
  homepage: string;
  /** Where its code can be read. */
  code: string;
  /** The repository it is in, or null. */
  repository: { id: string; url: string } | null;
  /** This one is installed, and not another one with the same id. */
  installed: boolean;
  /** Newest first. */
  versions: OfferedVersion[];
}

const RANK: Record<Trust, number> = { official: 3, reviewed: 2, unreviewed: 1 };
export const trustLevel = (org: Pick<OrgSettings, "pluginTrust">): Trust => (org.pluginTrust in RANK ? (org.pluginTrust as Trust) : "reviewed");
const http = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300) });

// ── Shipped with Flawtrail ──

async function asset(name: string): Promise<string | null> {
  const raw = await useStorage("assets:plugins").getItemRaw(name);
  if (raw === null || raw === undefined) return null;
  return typeof raw === "string" ? raw : Buffer.from(raw as Uint8Array).toString("utf8");
}

type Bundled = { package: PluginPackage; sha256: string; text: string };
let shipped: { index: string; plugins: Bundled[] } | null = null;

export async function bundledPlugins(): Promise<Bundled[]> {
  const text = (await asset("index.json")) ?? "[]";
  if (shipped?.index === text) return shipped.plugins;
  const index = JSON.parse(text) as { id: string; sha256: string }[];
  const read = await Promise.all(
    index.map(async ({ id, sha256 }) => {
      const text = await asset(`${id}.json`);
      if (!text || hashOf(text) !== sha256) return null;
      return { package: readPackage(text).package, sha256, text };
    }),
  );
  shipped = { index: text, plugins: read.filter((p) => p !== null) };
  return shipped.plugins;
}

// ── The catalogue ──

export function catalogConfig(): { url: string; keys: string[] } | null {
  const url = process.env.PLUGIN_CATALOG_URL?.trim();
  const keys = (process.env.PLUGIN_CATALOG_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  return url && keys.length ? { url, keys } : null;
}

/** A file the list names, from beside it. Check its SHA-256. */
export const fetchListed = (file: string, maxBytes: number) => fetchText(new URL(file, catalogConfig()!.url).href, maxBytes);

const fetchText = async (url: string, maxBytes: number) => {
  const r = await requestOutbound(url, { method: "GET", headers: { "user-agent": "Flawtrail" }, body: null, timeoutMs: 20_000, maxBytes, allowed: process.env.PLUGIN_ALLOWED_HOSTS ?? "", setting: "PLUGIN_ALLOWED_HOSTS" });
  if (r.status !== 200) throw new OutboundError(`${new URL(url).host} answered with status ${r.status}.`, false);
  return r.body.toString("utf8");
};

let opened: { key: string; catalog: Catalog } | null = null;

/** The newest list Flawtrail has, its signature checked again; null without one. */
export async function currentCatalog(): Promise<Catalog | null> {
  const config = catalogConfig();
  if (!config) return null;
  const row = await prisma.pluginCatalog.findUnique({ where: { id: "catalog" } });
  if (!row?.text || row.url !== config.url) return null;
  const key = hashOf([row.text, row.signature, ...config.keys].join("\n"));
  if (opened?.key !== key) {
    try {
      opened = { key, catalog: openCatalog(row.text, row.signature, config.keys) };
    } catch {
      return null;
    }
  }
  return opened.catalog;
}

/** Fetches the list again and stops what it withdraws. What goes wrong is kept for Settings. */
export async function refreshCatalog(): Promise<void> {
  const config = catalogConfig();
  if (!config) return;
  const row = await prisma.pluginCatalog.findUnique({ where: { id: "catalog" } });
  const same = row?.url === config.url;
  const save = (data: { text?: string; signature?: string; sequence?: number; fetchedAt?: Date; error: string }) =>
    prisma.pluginCatalog.upsert({ where: { id: "catalog" }, create: { url: config.url, ...data }, update: { url: config.url, ...(!same && { text: "", signature: "", sequence: 0, fetchedAt: null }), ...data } });
  try {
    const [text, signature] = await Promise.all([fetchText(config.url, MAX_CATALOG_BYTES), fetchText(`${config.url}.sig`, 10_000)]);
    const catalog = openCatalog(text, signature, config.keys, same ? row.sequence : 0);
    await save({ text, signature, sequence: catalog.sequence, fetchedAt: new Date(), error: isExpired(catalog) ? "The list is out of date. Its keeper has to publish a new one." : "" });
  } catch (e) {
    if (!(e instanceof CatalogError || e instanceof OutboundError)) console.error("[plugins] could not fetch the catalogue", e);
    await save({ error: e instanceof CatalogError || e instanceof OutboundError ? e.message : "The list couldn't be fetched." });
  }
  await stopWithdrawn();
}

/** Looks for new versions everywhere the organisation gets plugins from. Installs nothing. */
export async function refreshSources(): Promise<void> {
  await Promise.all([refreshCatalog(), (await orgSettings()).pluginRepositories && refreshRepositories()]);
}

/** Why this exact file was withdrawn, or "". */
export async function withdrawnReason(sha256: string): Promise<string> {
  const catalog = await currentCatalog();
  for (const p of catalog?.plugins ?? []) for (const v of p.versions) if (v.sha256 === sha256 && v.withdrawn) return v.withdrawn.reason;
  return "";
}

async function stopWithdrawn(): Promise<void> {
  const installed = await prisma.plugin.findMany({ where: { stopped: "", versionId: { not: null } }, select: { id: true, version: { select: { version: true, sha256: true } } } });
  for (const p of installed) {
    const reason = await withdrawnReason(p.version!.sha256);
    if (reason) await stopPlugin(p.id, `Version ${p.version!.version} was withdrawn: ${reason}`);
  }
}

// ── What can be installed ──

/**
 * Whom a plugin belongs to: its repository, or "" for everything that comes
 * another way. Settings, secrets and stored data stay with the plugin through
 * a new version, so that has to come from the same place. Otherwise anyone
 * could name a plugin "jira" and get the real one's.
 */
const homeOf = (v: { source: string; repository: string } | null | undefined) => (v?.source === "repository" ? v.repository : "");
const ELSEWHERE = "You have another plugin with the same id. Remove that one first.";
const installedHomes = async () => new Map((await prisma.plugin.findMany({ select: { id: true, version: { select: { source: true, repository: true } } } })).map((p) => [p.id, homeOf(p.version)]));

const NO_FILES = "Your organisation doesn't install plugins from files.";
const NO_REPOSITORIES = "Your organisation doesn't install plugins from untrusted repositories.";

type Listed = Pick<PluginManifest, "id" | "name" | "description" | "publisher" | "icon" | "category" | "license" | "homepage" | "source"> & { iconSvg?: string };
const offer = (m: Listed, versions: OfferedVersion[], repository: Offer["repository"] = null): Offer => ({
  id: m.id, name: m.name, description: m.description, publisher: m.publisher, icon: m.icon, iconImage: iconSource(m.iconSvg), category: m.category, license: m.license, homepage: m.homepage ?? "", code: m.source ?? "", repository, installed: false, versions,
});
const unlisted = { published: null, notes: "", refused: "" };

export async function offers(org: OrgSettings): Promise<Offer[]> {
  const [bundled, catalog, folder, repos, homes] = await Promise.all([bundledPlugins(), currentCatalog(), folderPlugins(), repositories(), installedHomes()]);
  const out = new Map<string, Offer>();
  for (const { package: { manifest: m, iconSvg }, sha256 } of bundled) out.set(m.id, offer({ ...m, iconSvg }, [{ ...unlisted, version: m.version, sha256, trust: "official", source: "bundled" }]));
  const expired = !!catalog && isExpired(catalog);
  for (const p of catalog?.plugins ?? []) {
    const versions = p.versions.map(
      (v): OfferedVersion => ({
        version: v.version,
        sha256: v.sha256,
        trust: v.trust,
        source: "catalog",
        published: v.published,
        notes: v.notes,
        refused: v.withdrawn
          ? `Withdrawn: ${v.withdrawn.reason}`
          : expired
            ? "The list of plugins is out of date."
            : v.api !== 1
              ? "It needs another version of Flawtrail."
              : RANK[v.trust] < RANK[trustLevel(org)]
                ? `Your organisation doesn't install ${TRUST_LEVELS[v.trust].label.toLowerCase()} plugins.`
                : "",
      }),
    );
    const own = out.get(p.id);
    // One that comes with Flawtrail keeps its name and maker; the list can add newer versions.
    if (own) own.versions.push(...versions.filter((v) => !own.versions.some((o) => o.sha256 === v.sha256)));
    else out.set(p.id, offer({ ...p, icon: p.icon, category: p.category as Listed["category"] }, versions));
  }
  for (const o of out.values()) {
    o.installed = homes.get(o.id) === "";
    if (homes.get(o.id)) for (const v of o.versions) v.refused ||= ELSEWHERE;
  }

  // Everything else keeps to itself, beside the plugins that have a keeper.
  const taken = (id: string) => (out.has(id) ? `Its id belongs to ${out.get(id)!.name}, which ${bundled.some((b) => b.package.manifest.id === id) ? "comes with Flawtrail" : "is on the list of plugins"}. Its author has to choose another.` : "");
  const others = new Map<string, Offer>();
  const add = (m: Listed, v: OfferedVersion, repository: Offer["repository"]) => {
    const key = `${repository?.id ?? ""} ${m.id}`;
    const home = homes.get(m.id);
    const same = home === (repository?.url ?? "");
    const clash = taken(m.id);
    const known = others.get(key) ?? offer(m, [], repository);
    known.installed = same && !(clash && !repository);
    // A version that is there twice counts once: the newest file, which comes first.
    if (!known.versions.some((x) => x.version === v.version)) known.versions.push({ ...v, refused: v.refused || clash || (home !== undefined && !same ? ELSEWHERE : "") });
    others.set(key, known);
  };
  for (const { package: { manifest: m, iconSvg }, sha256 } of folder.plugins) add({ ...m, iconSvg }, { ...unlisted, version: m.version, sha256, trust: "private", source: "folder", refused: org.pluginFiles ? "" : NO_FILES }, null);
  for (const r of repos) for (const { manifest: m, iconSvg, sha256 } of r.plugins) add({ ...m, iconSvg }, { ...unlisted, version: m.version, sha256, trust: "untrusted", source: "repository", refused: org.pluginRepositories ? "" : NO_REPOSITORIES }, { id: r.id, url: r.url });

  const all = [...out.values(), ...others.values()];
  for (const o of all) o.versions.sort((a, b) => compareVersions(b.version, a.version));
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

/** The newest version someone could install now. */
export const newest = (o: Offer | undefined) => o?.versions.find((v) => !v.refused) ?? null;

/** What there is to change an installed plugin to, or null. A file in the folder that was built again counts too. */
export function updateFor(p: { id: string; version: string; sha256: string }, all: Offer[]): OfferedVersion | null {
  const next = newest(all.find((o) => o.installed && o.id === p.id));
  if (!next || !p.version) return null;
  const newer = compareVersions(next.version, p.version);
  return newer > 0 || (newer === 0 && next.source === "folder" && next.sha256 !== p.sha256) ? next : null;
}

export interface PluginFile {
  text: string;
  sha256: string;
  package: PluginPackage;
  source: PluginSource;
  /** The address of the repository it is from, or "". */
  repository: string;
  trust: InstalledTrust;
}
export type PluginChoice = { source: "bundled" | "catalog" | "folder"; id: string; sha256: string } | { source: "repository"; repository: string; id: string; sha256: string } | { source: "file"; file: string };

/** The file behind a choice, after every check that doesn't need a person. Throws what to tell them. */
export async function openChoice(choice: PluginChoice): Promise<PluginFile> {
  const org = await orgSettings();
  if (choice.source === "file") {
    if (!org.pluginFiles) throw http(403, "Your organisation doesn't install plugins from files. An administrator can allow it under Settings → Plugins.");
    const { package: pkg, hash } = open(choice.file);
    const reason = await withdrawnReason(hash);
    if (reason) throw http(409, `This version was withdrawn: ${reason}`);
    if ((await installedHomes()).get(pkg.manifest.id)) throw http(409, ELSEWHERE);
    return { text: choice.file, sha256: hash, package: pkg, source: "file", repository: "", trust: "private" };
  }
  const repository = choice.source === "repository" ? choice.repository : undefined;
  const from = (await offers(org)).find((o) => o.id === choice.id && o.repository?.id === repository && o.versions.some((v) => v.source === choice.source));
  const offered = from?.versions.find((v) => v.sha256 === choice.sha256 && v.source === choice.source);
  if (!from || !offered) throw notFound("That version");
  if (offered.refused) throw http(409, offered.refused);
  const reason = await withdrawnReason(offered.sha256);
  if (reason) throw http(409, `This version was withdrawn: ${reason}`);
  const text = await fetchOffered(from, offered);
  if (hashOf(text) !== offered.sha256) throw http(502, offered.source === "catalog" ? "The file isn't the one that was reviewed, so it wasn't installed." : "The file changed since Flawtrail looked. Check for new versions and try again.");
  const pkg = open(text).package;
  if (pkg.manifest.id !== choice.id || pkg.manifest.version !== offered.version) throw http(502, "The file holds another plugin than the list says.");
  return { text, sha256: offered.sha256, package: pkg, source: offered.source, repository: from.repository?.url ?? "", trust: offered.trust };
}

async function fetchOffered(from: Offer, v: OfferedVersion): Promise<string> {
  if (v.source === "bundled") return (await bundledPlugins()).find((p) => p.sha256 === v.sha256)!.text;
  if (v.source === "folder") return (await folderPlugins()).plugins.find((p) => p.sha256 === v.sha256)?.text ?? "";
  try {
    if (v.source === "repository") {
      const r = (await repositories()).find((x) => x.id === from.repository!.id);
      return await readRepositoryPlugin(from.repository!.url, r!.plugins.find((p) => p.sha256 === v.sha256)!);
    }
    const { file } = (await currentCatalog())!.plugins.find((p) => p.id === from.id)!.versions.find((x) => x.sha256 === v.sha256)!;
    return await fetchListed(file, MAX_PACKAGE_BYTES);
  } catch (e) {
    throw http(502, repositoryProblem(e) ?? "The plugin couldn't be fetched.");
  }
}

function open(text: string) {
  try {
    return readPackage(text);
  } catch (e) {
    if (e instanceof PackageError) throw http(400, e.message);
    throw e;
  }
}
