import { CatalogError, MAX_CATALOG_BYTES, PUBLIC_CATALOG, TRUST_LEVELS, isExpired, openCatalog, type Catalog, type InstalledTrust, type Trust } from "@flawtrail/plugin-kit/catalog";
import { iconSource } from "@flawtrail/plugin-kit/icon";
import { MAX_PACKAGE_BYTES, PackageError, hashOf, readPackage, type PluginPackage } from "@flawtrail/plugin-kit/package";
import { demoOn, OutboundError, requestOutbound, and, type Row } from "@flawtrail/db";
import { compareVersions, needsWords, PLUGIN_API, worksIn, type PluginManifest } from "@flawtrail/plugin-kit";
import { stopPlugin } from "./active";
import { folderPlugins } from "./folder";
import { flawtrailVersion } from "./version";
import { readRepositoryPlugin, refreshRepositories, repositories, repositoryProblem } from "./repositories";

// Where plugins come from:
//
//   bundled     the official ones, shipped inside this server. As trustworthy
//               as Flawtrail, because they are Flawtrail.
//   catalog     a signed list on the internet: the public one, with newer
//               versions of the official plugins and what others share, or one
//               the operator chose (PLUGIN_CATALOG_URL). Flawtrail only believes
//               it when a key it knows signed it, and only runs the exact files
//               it names.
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
  /** The Flawtrail it waits for, when nothing else is in the way. */
  needs: string;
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
export const trustLevel = (org: Pick<Row<"OrgSettings">, "pluginTrust">): Trust => (org.pluginTrust in RANK ? (org.pluginTrust as Trust) : "reviewed");
const http = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300) });

// ── Shipped with Flawtrail ──

/** One of the files of plugins/dist, which holds the report themes too (theme-sources.ts). */
export async function shippedFile(name: string): Promise<string | null> {
  const raw = await useStorage("assets:plugins").getItemRaw(name);
  if (raw === null || raw === undefined) return null;
  return typeof raw === "string" ? raw : Buffer.from(raw as Uint8Array).toString("utf8");
}

type Bundled = { package: PluginPackage; sha256: string; text: string; notes: string };
let shipped: { index: string; plugins: Bundled[] } | null = null;

export async function bundledPlugins(): Promise<Bundled[]> {
  const text = (await shippedFile("index.json")) ?? "[]";
  if (shipped?.index === text) return shipped.plugins;
  const index = JSON.parse(text) as { id: string; sha256: string; notes?: string }[];
  const read = await Promise.all(
    index.map(async ({ id, sha256, notes = "" }) => {
      const text = await shippedFile(`${id}.json`);
      if (!text || hashOf(text) !== sha256) return null;
      const pkg = readPackage(text).package;
      // Keep the listing small. Reload a large application only when selected.
      const stored = pkg.application ? "" : text;
      delete pkg.application;
      return { package: pkg, sha256, text: stored, notes };
    }),
  );
  shipped = { index: text, plugins: read.filter((p) => p !== null) };
  return shipped.plugins;
}

// ── The catalogue ──

/** Which list the operator wants, or null and why there is none. */
export function catalogConfig(): { url: string; keys: string[]; home: string } | { url: null; why: string } {
  if (demoOn()) return { url: null, why: "Turned off in the demo." };
  const url = process.env.PLUGIN_CATALOG_URL?.trim();
  if (!url) return PUBLIC_CATALOG;
  if (url === "off") return { url: null, why: "Turned off on this server, with PLUGIN_CATALOG_URL." };
  const keys = (process.env.PLUGIN_CATALOG_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  return keys.length ? { url, keys, home: "" } : { url: null, why: "This server has a PLUGIN_CATALOG_URL, but no PLUGIN_CATALOG_KEYS to check its list with." };
}

/** The list that is read here, or null when the operator or an administrator doesn't want one. */
export async function catalogInUse() {
  const config = catalogConfig();
  return config.url !== null && (await orgSettings()).pluginCatalog ? config : null;
}

/** A file the list names, from beside it. Check its SHA-256. */
export async function fetchListed(file: string, maxBytes: number): Promise<string> {
  const config = await catalogInUse();
  if (!config) throw new OutboundError("The list of plugins is turned off.", false);
  return fetchText(new URL(file, config.url).href, maxBytes);
}

const fetchText = async (url: string, maxBytes: number) => {
  const r = await requestOutbound(url, { method: "GET", headers: { "user-agent": "Flawtrail" }, body: null, timeoutMs: 20_000, maxBytes, allowed: process.env.PLUGIN_ALLOWED_HOSTS ?? "", setting: "PLUGIN_ALLOWED_HOSTS" });
  if (r.status !== 200) throw new OutboundError(`${new URL(url).host} answered with status ${r.status}.`, false);
  return r.body.toString("utf8");
};

let opened: { key: string; catalog: Catalog } | null = null;

/** The newest list Flawtrail has, its signature checked again; null without one. */
export async function currentCatalog(): Promise<Catalog | null> {
  const config = await catalogInUse();
  if (!config) return null;
  const row = await db.PluginCatalog.first({ id: "catalog" });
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

/** Fetches the list again and stops what it withdraws. What goes wrong is kept for Settings. False when it is worth another try soon. */
export async function refreshCatalog(): Promise<boolean> {
  const config = await catalogInUse();
  if (!config) return true;
  let read = true;
  const row = await db.PluginCatalog.first({ id: "catalog" });
  const same = row?.url === config.url;
  const save = (data: { text?: string; signature?: string; sequence?: number; fetchedAt?: Date; error: string }) =>
    db.PluginCatalog.upsert({ create: { url: config.url, ...data }, update: { url: config.url, ...(!same && { text: "", signature: "", sequence: 0, fetchedAt: null }), ...data }, conflictOn: ["id"] });
  try {
    const [text, signature] = await Promise.all([fetchText(config.url, MAX_CATALOG_BYTES), fetchText(`${config.url}.sig`, 10_000)]);
    const catalog = openCatalog(text, signature, config.keys, same ? row.sequence : 0);
    await save({ text, signature, sequence: catalog.sequence, fetchedAt: new Date(), error: isExpired(catalog) ? "The list is out of date. Its publisher has to release a new one." : "" });
  } catch (e) {
    read = false;
    if (!(e instanceof CatalogError || e instanceof OutboundError)) console.error("[plugins] could not fetch the catalogue", e);
    await save({ error: e instanceof CatalogError || e instanceof OutboundError ? e.message : "The list couldn't be downloaded." });
  }
  await stopWithdrawn();
  return read;
}

/** Looks for new versions everywhere the organisation gets plugins from. Installs nothing. False when the list couldn't be read. */
export async function refreshSources(): Promise<boolean> {
  const [read] = await Promise.all([refreshCatalog(), (await orgSettings()).pluginRepositories && refreshRepositories()]);
  return read;
}

type AFile = { id: string; version: string; sha256: string; source: string };
/**
 * Why this file was withdrawn, or "". That is about one exact file, except for
 * a plugin that comes with Flawtrail: it is built again with every release, so
 * the same version can be another file.
 */
const withdrawal = (catalog: Catalog | null, f: AFile): string => {
  for (const p of catalog?.plugins ?? [])
    for (const v of p.versions) if (v.withdrawn && (v.sha256 === f.sha256 || (f.source === "bundled" && p.id === f.id && v.version === f.version))) return v.withdrawn.reason;
  return "";
};
export const withdrawnReason = async (f: AFile) => withdrawal(await currentCatalog(), f);

async function stopWithdrawn(): Promise<void> {
  const installed = await db.Plugin.where((p) => and(p.stopped.eq(""), p.versionId.isNotNull())).select("id").include("version", (p) => p.select("version", "sha256", "source")).all();
  for (const p of installed) {
    const reason = await withdrawnReason({ ...p.version!, id: p.id });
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
const ELSEWHERE = "You already have another plugin with the same ID. Remove it first.";
const installedHomes = async () => new Map((await db.Plugin.select("id").include("version", (p) => p.select("source", "repository")).all()).map((p) => [p.id, homeOf(p.version)]));

/** Why nothing else can be called this, or "". The ones that have a keeper can't be replaced by somebody's own, also not by a file. */
function taken(id: string, bundled: Bundled[], catalog: Catalog | null): string {
  const own = bundled.find((b) => b.package.manifest.id === id)?.package.manifest;
  const name = own?.name ?? catalog?.plugins.find((p) => p.id === id)?.name;
  return name ? `Its ID belongs to ${name}, which ${own ? "comes with Flawtrail" : "is on the list of plugins"}. Its author has to choose another ID.` : "";
}

const NO_FILES = "Your organisation doesn't allow plugins from files.";
const NO_REPOSITORIES = "Your organisation doesn't allow plugins from untrusted repositories.";

type Listed = Pick<PluginManifest, "id" | "name" | "description" | "publisher" | "icon" | "category" | "license" | "homepage" | "source"> & { iconSvg?: string };
const offer = (m: Listed, versions: OfferedVersion[], repository: Offer["repository"] = null): Offer => ({
  id: m.id, name: m.name, description: m.description, publisher: m.publisher, icon: m.icon, iconImage: iconSource(m.iconSvg), category: m.category, license: m.license, homepage: m.homepage ?? "", code: m.source ?? "", repository, installed: false, versions,
});
const unlisted = { published: null, notes: "", refused: "", needs: "" };

export async function offers(org: Row<"OrgSettings">): Promise<Offer[]> {
  const [bundled, catalog, folder, repos, homes] = await Promise.all([bundledPlugins(), currentCatalog(), folderPlugins(), repositories(), installedHomes()]);
  const out = new Map<string, Offer>();
  for (const { package: { manifest: m, iconSvg }, sha256, notes } of bundled) {
    const gone = withdrawal(catalog, { id: m.id, version: m.version, sha256, source: "bundled" });
    out.set(m.id, offer({ ...m, iconSvg }, [{ ...unlisted, version: m.version, sha256, trust: "official", source: "bundled", notes, refused: gone && `Withdrawn: ${gone}` }]));
  }
  const expired = !!catalog && isExpired(catalog);
  const here = flawtrailVersion();
  for (const p of catalog?.plugins ?? []) {
    const versions = p.versions.map((v): OfferedVersion => {
      const refused = v.withdrawn
        ? `Withdrawn: ${v.withdrawn.reason}`
        : expired
          ? "The list of plugins is out of date."
          : RANK[v.trust] < RANK[trustLevel(org)]
            ? `Your organisation doesn't allow ${TRUST_LEVELS[v.trust].label.toLowerCase()} plugins.`
            : "";
      const needs = !refused && v.minFlawtrail && !worksIn(here, v.minFlawtrail) ? v.minFlawtrail : "";
      return {
        version: v.version, sha256: v.sha256, trust: v.trust, source: "catalog", published: v.published, notes: v.notes, needs,
        refused: refused || (needs ? needsWords(needs) : v.api !== PLUGIN_API ? "It requires another version of Flawtrail." : ""),
      };
    });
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
  const others = new Map<string, Offer>();
  const add = (m: Listed, v: OfferedVersion, repository: Offer["repository"]) => {
    const key = `${repository?.id ?? ""} ${m.id}`;
    const home = homes.get(m.id);
    const same = home === (repository?.url ?? "");
    const clash = taken(m.id, bundled, catalog);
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

/** A still newer version of an installed plugin that this Flawtrail is too old for, or null. */
export function laterVersion(p: { id: string; version: string; sha256: string }, all: Offer[]): Pick<OfferedVersion, "version" | "needs"> | null {
  const have = updateFor(p, all)?.version ?? p.version;
  const v = have && all.find((o) => o.installed && o.id === p.id)?.versions.find((x) => x.needs);
  return v && compareVersions(v.version, have) > 0 ? { version: v.version, needs: v.needs } : null;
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
    if (!org.pluginFiles) throw http(403, "Your organisation doesn't allow plugins from files. An administrator can allow it under Settings → Plugins.");
    const { package: pkg, hash } = open(choice.file, flawtrailVersion());
    const reason = await withdrawnReason({ id: pkg.manifest.id, version: pkg.manifest.version, sha256: hash, source: "file" });
    if (reason) throw http(409, `This version was withdrawn: ${reason}`);
    const clash = taken(pkg.manifest.id, await bundledPlugins(), await currentCatalog());
    if (clash) throw http(409, clash);
    if ((await installedHomes()).get(pkg.manifest.id)) throw http(409, ELSEWHERE);
    return { text: choice.file, sha256: hash, package: pkg, source: "file", repository: "", trust: "private" };
  }
  const repository = choice.source === "repository" ? choice.repository : undefined;
  const from = (await offers(org)).find((o) => o.id === choice.id && o.repository?.id === repository && o.versions.some((v) => v.source === choice.source));
  const offered = from?.versions.find((v) => v.sha256 === choice.sha256 && v.source === choice.source);
  if (!from || !offered) throw notFound("That version");
  if (offered.refused) throw http(409, offered.refused);
  const reason = await withdrawnReason({ ...offered, id: from.id });
  if (reason) throw http(409, `This version was withdrawn: ${reason}`);
  const text = await fetchOffered(from, offered);
  if (hashOf(text) !== offered.sha256) throw http(502, offered.source === "catalog" ? "The file doesn't match the reviewed version, so it wasn't installed." : "The file has changed. Check for new versions and try again.");
  // What comes with this Flawtrail was made for it, whatever version it is called between two releases.
  const pkg = open(text, offered.source === "bundled" ? undefined : flawtrailVersion()).package;
  if (pkg.manifest.id !== choice.id || pkg.manifest.version !== offered.version) throw http(502, "The file contains a different plugin than the list says, so it wasn't installed.");
  return { text, sha256: offered.sha256, package: pkg, source: offered.source, repository: from.repository?.url ?? "", trust: offered.trust };
}

async function fetchOffered(from: Offer, v: OfferedVersion): Promise<string> {
  if (v.source === "bundled") {
    const item = (await bundledPlugins()).find(p => p.sha256 === v.sha256);
    if (!item) throw notFound("That version");
    return item.text || (await shippedFile(item.package.manifest.id + ".json")) || "";
  }
  if (v.source === "folder") return (await folderPlugins()).plugins.find((p) => p.sha256 === v.sha256)?.text ?? "";
  try {
    if (v.source === "repository") {
      const r = (await repositories()).find((x) => x.id === from.repository!.id);
      return await readRepositoryPlugin(from.repository!.url, r!.plugins.find((p) => p.sha256 === v.sha256)!);
    }
    const { file } = (await currentCatalog())!.plugins.find((p) => p.id === from.id)!.versions.find((x) => x.sha256 === v.sha256)!;
    return await fetchListed(file, MAX_PACKAGE_BYTES);
  } catch (e) {
    throw http(502, repositoryProblem(e) ?? "The plugin couldn't be downloaded.");
  }
}

function open(text: string, version?: string) {
  try {
    return readPackage(text, version);
  } catch (e) {
    if (e instanceof PackageError) throw http(400, e.message);
    throw e;
  }
}
