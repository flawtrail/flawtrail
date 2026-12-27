import { CATALOG_FORMAT, parseCatalog, type Catalog, type Trust } from "./catalog.ts";
import { compareVersions } from "./manifest.ts";
import { readPackage } from "./package.ts";
import { readTheme, THEME_FORMAT } from "./theme.ts";

// Putting files on a signed list, for `catalog add` and for whoever publishes
// many at once. catalog.ts reads lists; this writes them.

const DAY = 86_400_000;
type ThemeVersion = Catalog["themes"][number]["versions"][number];

/** What CHANGELOG.md says about one version: plain text, with a line for each point. */
export function notesFor(changelog: string, version: string): string {
  const [, after = ""] = `\n${changelog.replaceAll("\r\n", "\n")}`.split(`\n## ${version}\n`);
  return after.split("\n## ")[0]!.trim().replace(/([^\n])\n(?![\n-])/g, "$1 ").replace(/ {2,}/g, " ");
}

export function isTheme(text: string): boolean {
  try {
    return (JSON.parse(text) as { format?: unknown } | null)?.format === THEME_FORMAT;
  } catch {
    return false;
  }
}

export const emptyCatalog = (name = "Flawtrail"): Catalog => ({ format: CATALOG_FORMAT, name, sequence: 1, issued: new Date().toISOString(), expires: new Date(Date.now() + DAY).toISOString(), plugins: [], themes: [] });

/** Every change makes a newer list, which has to be signed again. */
export function nextIssue(c: Catalog, days = 90): string {
  const now = Date.now();
  const text = `${JSON.stringify({ ...c, sequence: c.sequence + 1, issued: new Date(now).toISOString(), expires: new Date(now + days * DAY).toISOString() }, null, 1)}\n`;
  parseCatalog(text);
  return text;
}

export interface ListAs {
  /** Where the file is, from the list's own folder. */
  file: string;
  trust: Trust;
  notes?: string;
  /** Its maker handed it over to somebody else. */
  newPublisher?: boolean;
}

/** Lists a plugin or theme file, in place. */
export function listFile(c: Catalog, text: string, as: ListAs): { id: string; name: string; version: string } {
  /** The entry with this version added. A version is one file for good: people already approved it. */
  const release = <V extends ThemeVersion>(before: { versions: V[] } | undefined, id: string, version: string, sha256: string, minFlawtrail: string | undefined, extra: Omit<V, keyof ThemeVersion>) => {
    const same = before?.versions.find((v) => v.version === version);
    if (same && same.sha256 !== sha256) throw new Error(`${id} ${version} is already listed with other contents. Raise the version.`);
    const v = { version, sha256, size: Buffer.byteLength(text), file: as.file, trust: as.trust, published: same?.published ?? new Date().toISOString(), notes: as.notes ?? same?.notes ?? "", ...(minFlawtrail && { minFlawtrail }), ...extra, ...(same?.withdrawn && { withdrawn: same.withdrawn }) } as V;
    return [v, ...(before?.versions ?? []).filter((x) => x !== same)].sort((a, b) => compareVersions(b.version, a.version));
  };
  /** An id stays with whoever made it: everyone who has it is offered its new versions. */
  const keepsMaker = (before: { id: string; publisher: string } | undefined, publisher: string) => {
    if (before && before.publisher !== publisher && !as.newPublisher) throw new Error(`"${before.id}" belongs to ${before.publisher}, and this file is by ${publisher}. It needs another id. Did they hand it over? Then add --new-publisher.`);
  };
  const put = <T extends { id: string; name: string }>(list: T[], entry: T) => [...list.filter((x) => x.id !== entry.id), entry].sort((a, b) => a.name.localeCompare(b.name));
  if (isTheme(text)) {
    const { theme: t, hash } = readTheme(text);
    const before = c.themes.find((x) => x.id === t.id);
    keepsMaker(before, t.publisher);
    const versions = release(before, t.id, t.version, hash, t.minFlawtrail, {});
    c.themes = put(c.themes, { id: t.id, name: t.name, description: t.description, publisher: t.publisher, license: t.license, source: t.source ?? "", versions });
    return { id: t.id, name: t.name, version: t.version };
  }
  const { package: { manifest: m, iconSvg = "" }, hash } = readPackage(text);
  const before = c.plugins.find((x) => x.id === m.id);
  keepsMaker(before, m.publisher);
  const versions = release(before, m.id, m.version, hash, m.minFlawtrail, { permissions: [...m.permissions], hosts: m.hosts, api: m.api });
  c.plugins = put(c.plugins, { id: m.id, name: m.name, description: m.description, publisher: m.publisher, icon: m.icon, iconSvg, category: m.category, license: m.license, source: m.source ?? "", versions });
  return { id: m.id, name: m.name, version: m.version };
}
