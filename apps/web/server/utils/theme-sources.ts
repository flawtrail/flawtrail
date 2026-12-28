import { OutboundError } from "@flawtrail/db";
import type { ThemeOrigin } from "@flawtrail/core";
import { compareVersions, needsWords, worksIn } from "@flawtrail/plugin-kit";
import { isExpired, type Catalog, type InstalledTrust } from "@flawtrail/plugin-kit/catalog";
import { PackageError, hashOf } from "@flawtrail/plugin-kit/package";
import { MAX_THEME_BYTES, readTheme, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { currentCatalog, fetchListed, shippedFile } from "./plugins/catalog";
import { flawtrailVersion } from "./plugins/version";

// Which report themes there are to have, and in which versions. They come from
// two places:
//
//   bundled   the files that came with this Flawtrail (themes/ in the
//             repository), which need no internet
//   catalog   the signed list, the same one as for plugins (plugins/catalog.ts)
//
// A theme that is in both is one theme here, with the versions of both. A
// version is known by the SHA-256 of its file, so another theme that calls
// itself the same can't take its place.

export interface KnownVersion {
  version: string;
  sha256: string;
  trust: InstalledTrust;
  source: "bundled" | "catalog";
  published: string | null;
  notes: string;
  size: number;
  /** Its file can be had now. An older one that came with Flawtrail is only known. */
  here: boolean;
  /** Why it was withdrawn, or "". */
  withdrawn: string;
  /** The Flawtrail it waits for, or "". */
  needs: string;
}
export interface KnownTheme {
  id: string;
  name: string;
  description: string;
  publisher: string;
  license: string;
  url: string;
  /** It comes with Flawtrail. */
  builtIn: boolean;
  /** Newest first. */
  versions: KnownVersion[];
}
export interface ShippedTheme {
  theme: SharedTheme;
  sha256: string;
  size: number;
  /** Every version it ever had, newest first. */
  versions: { version: string; sha256: string; notes: string }[];
}

const http = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300) });
export const canBeHad = (v: KnownVersion) => v.here && !v.withdrawn && !v.needs;

/** The themes of both places, in the order Flawtrail has its own, and then as listed. `here`: the version of Flawtrail that runs. */
export function mergeThemeSources(shipped: ShippedTheme[], catalog: Catalog | null, here: string): KnownTheme[] {
  const expired = !!catalog && isExpired(catalog);
  const listed = new Map((catalog?.themes ?? []).map((e) => [e.id, e]));
  const own = shipped.map(({ theme: t, sha256, size, versions }): KnownTheme => ({
    id: t.id, name: t.name, description: t.description, publisher: t.publisher, license: t.license, url: t.source ?? "", builtIn: true,
    versions: versions.map((v) => ({ ...v, trust: "official", source: "bundled", published: null, size: v.sha256 === sha256 ? size : 0, here: v.sha256 === sha256, withdrawn: "", needs: "" })),
  }));
  const add = (to: KnownTheme, e: Catalog["themes"][number]) => {
    for (const v of e.versions) {
      const known = to.versions.find((x) => x.sha256 === v.sha256);
      const more = { published: v.published, withdrawn: v.withdrawn?.reason ?? "" };
      if (known?.here) Object.assign(known, more);
      else {
        const row: KnownVersion = { ...more, version: v.version, sha256: v.sha256, trust: v.trust, source: "catalog", notes: v.notes, size: v.size, here: !expired, needs: v.minFlawtrail && !worksIn(here, v.minFlawtrail) ? v.minFlawtrail : "" };
        if (known) Object.assign(known, row);
        else to.versions.push(row);
      }
    }
    to.versions.sort((a, b) => compareVersions(b.version, a.version));
    return to;
  };
  for (const t of own) {
    const e = listed.get(t.id);
    // The keeper of the list says it is ours, or it has a file that is.
    if (!e || !e.versions.some((v) => v.trust === "official" || t.versions.some((x) => x.sha256 === v.sha256))) continue;
    add(t, e);
    listed.delete(t.id);
  }
  return [...own, ...[...listed.values()].map((e) => add({ id: e.id, name: e.name, description: e.description, publisher: e.publisher, license: e.license, url: e.source, builtIn: false, versions: [] }, e))];
}

/** What there is for a theme that is here already: the version it has, the newest it can have, and one that waits for a newer Flawtrail. */
export function versionsFor(origin: Pick<ThemeOrigin, "sha256" | "version">, all: KnownTheme[]): { theme: KnownTheme; now: KnownVersion; next: KnownVersion | null; later: KnownVersion | null } | null {
  const theme = all.find((t) => t.versions.some((v) => v.sha256 === origin.sha256));
  if (!theme) return null;
  const newer = theme.versions.filter((v) => compareVersions(v.version, origin.version) > 0);
  const next = newer.find(canBeHad) ?? null;
  const later = newer.find((v) => v.here && !v.withdrawn && v.needs && (!next || compareVersions(v.version, next.version) > 0)) ?? null;
  return { theme, now: theme.versions.find((v) => v.sha256 === origin.sha256)!, next, later };
}

// ── The files that came with this Flawtrail ──

let shipped: { index: string; themes: ShippedTheme[] } | null = null;

export async function bundledThemes(): Promise<ShippedTheme[]> {
  const index = (await shippedFile("themes/index.json")) ?? "[]";
  if (shipped?.index === index) return shipped.themes;
  const read = await Promise.all(
    (JSON.parse(index) as { id: string; versions: ShippedTheme["versions"] }[]).map(async ({ id, versions }) => {
      const text = await shippedFile(`themes/${id}.json`);
      const newest = versions[0];
      // It was made for this Flawtrail, whatever version that is called between two releases.
      return text && newest && hashOf(text) === newest.sha256 ? { theme: readTheme(text).theme, sha256: newest.sha256, size: Buffer.byteLength(text), versions } : null;
    }),
  );
  shipped = { index, themes: read.filter((t) => t !== null) };
  return shipped.themes;
}

export async function knownThemes(): Promise<KnownTheme[]> {
  const [own, catalog] = await Promise.all([bundledThemes(), currentCatalog()]);
  return mergeThemeSources(own, catalog, flawtrailVersion());
}

// ── Files ──

export function openTheme(text: string, flawtrail?: string) {
  try {
    return readTheme(text, flawtrail);
  } catch (e) {
    if (e instanceof PackageError) throw http(400, e.message);
    throw e;
  }
}

// Files are looked at more than once: on a card, in the preview, when installed.
const read = new Map<string, { theme: SharedTheme; size: number }>();
const MAX_KEPT = 48 * 1024 * 1024;

/** The file behind a version, exactly that one. */
export async function themeFile(sha256: string): Promise<{ theme: SharedTheme; version: KnownVersion }> {
  const known = (await knownThemes()).find((t) => t.versions.some((v) => v.sha256 === sha256));
  const version = known?.versions.find((v) => v.sha256 === sha256);
  if (!known || !version) throw notFound("That theme");
  const ours = (await bundledThemes()).find((t) => t.sha256 === sha256);
  if (ours) return { theme: ours.theme, version };
  if (version.needs) throw http(409, needsWords(version.needs));
  const kept = read.get(sha256);
  if (kept) return { theme: kept.theme, version };
  const file = (await currentCatalog())?.themes.flatMap((e) => e.versions).find((v) => v.sha256 === sha256)?.file;
  if (!file) throw notFound("That version");
  let text: string;
  try {
    text = await fetchListed(file, MAX_THEME_BYTES);
  } catch (e) {
    throw http(502, e instanceof OutboundError ? e.message : "The theme couldn't be downloaded.");
  }
  if (hashOf(text) !== sha256) throw http(502, "The file doesn't match the reviewed version, so it wasn't used.");
  const { theme } = openTheme(text, flawtrailVersion());
  if (theme.id !== known.id || theme.version !== version.version) throw http(502, "The file contains a different theme than the list says, so it wasn't used.");
  read.set(sha256, { theme, size: text.length });
  let total = 0;
  for (const [key, v] of [...read].reverse()) if ((total += v.size) > MAX_KEPT) read.delete(key);
  return { theme, version };
}

/** One of the themes that come with Flawtrail as it is now, to start a new one from: the newest version, or the one on board when the list can't be reached. */
export async function themeToStartFrom(id: string | null | undefined): Promise<{ theme: SharedTheme; version: KnownVersion }> {
  const own = (await knownThemes()).filter((t) => t.builtIn);
  const versions = (id ? own.find((t) => t.id === id) : own[0])?.versions.filter(canBeHad) ?? [];
  for (const v of versions) {
    try {
      return await themeFile(v.sha256);
    } catch (e) {
      if (v === versions.at(-1)) throw e;
    }
  }
  throw notFound("That theme");
}
