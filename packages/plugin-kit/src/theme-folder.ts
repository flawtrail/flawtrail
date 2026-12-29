import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { notesFor } from "./listing.ts";
import { compareVersions } from "./manifest.ts";
import { themeFromFiles } from "./theme-files.ts";
import { readTheme, writeTheme, type SharedTheme } from "./theme.ts";

// The themes that come with Flawtrail: a folder with a folder for each, and
// versions.json, which knows the SHA-256 of every version there ever was. A
// version is one file for good, so nobody has two that are called the same,
// and an installation can tell which one it has.

/** In the order a new installation gets them. The first is its default. */
type Versions = Record<string, Record<string, string>>;
const VERSIONS = "versions.json";

export interface ThemeRelease {
  version: string;
  sha256: string;
  notes: string;
}
export interface BuiltTheme {
  theme: SharedTheme;
  /** The file, and its SHA-256. */
  text: string;
  sha256: string;
  /** Every version so far, newest first. */
  versions: ThemeRelease[];
  /** This version isn't in versions.json yet. */
  isNew: boolean;
}

/** More than any theme has: somebody pointed at the wrong folder. */
const MOST_FILES = 500;

/** What is in a theme's folder, by path: text as text, what is in assets/ as base64. */
export async function readThemeFolder(folder: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const read = async (inside: string) => {
    // What starts with a dot is an editor's or Git's.
    const entries = (await readdir(join(folder, inside), { withFileTypes: true })).filter((e) => !e.name.startsWith("."));
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = `${inside}${e.name}`;
      if (e.isDirectory()) await read(`${name}/`);
      else if (e.isFile()) {
        if (Object.keys(files).length === MOST_FILES) throw new Error(`There are more than ${MOST_FILES} files in ${folder}. Is it the folder of a theme?`);
        files[name] = await readFile(join(folder, name), name.startsWith("assets/") ? "base64" : "utf8");
      }
    }
  };
  await read("");
  return files;
}

/** The file for the theme in this folder. The same content always gives the same bytes. */
export async function buildTheme(folder: string): Promise<{ theme: SharedTheme; text: string; sha256: string; changelog: string }> {
  const files = await readThemeFolder(folder);
  const text = writeTheme(themeFromFiles(files));
  const { theme, hash } = readTheme(text);
  return { theme, text, sha256: hash, changelog: files["CHANGELOG.md"] ?? "" };
}

/** All themes in this folder. Refuses contents that changed while the version didn't. */
export async function buildThemes(root: string): Promise<BuiltTheme[]> {
  const known = JSON.parse(await readFile(join(root, VERSIONS), "utf8")) as Versions;
  const folders = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  const gone = Object.keys(known).find((id) => !folders.includes(id));
  if (gone) throw new Error(`themes/${gone} is missing. People have that theme, so it can't go away.`);
  const inOrder = [...Object.keys(known), ...folders.filter((f) => !known[f]).sort()];
  return Promise.all(
    inOrder.map(async (id) => {
      try {
        const { theme, text, sha256, changelog } = await buildTheme(join(root, id));
        if (theme.id !== id) throw new Error(`The folder is called ${id}, but the theme's id is ${theme.id}.`);
        if (theme.source && !theme.source.endsWith(`/themes/${id}`)) throw new Error('"source" in theme.json is the address of another folder.');
        // In every installation there is one set of components, for all themes.
        const other = theme.components.find((c) => !c.name.startsWith(`${id}-`));
        if (other) throw new Error(`Its component ${other.name} has to be called ${id}-${other.name}, or it could be somebody else's.`);
        const before = known[id] ?? {};
        const recorded = before[theme.version];
        if (recorded && recorded !== sha256) throw new Error(`Its contents changed, but it is still version ${theme.version}, which people have already. Raise the version in theme.json and say what is new in CHANGELOG.md.`);
        const newer = Object.keys(before).find((v) => compareVersions(v, theme.version) > 0);
        if (newer) throw new Error(`theme.json says version ${theme.version}, and there is a ${newer} already.`);
        const versions = Object.entries({ ...before, [theme.version]: sha256 })
          .map(([version, sha]) => ({ version, sha256: sha, notes: notesFor(changelog, version) }))
          .sort((a, b) => compareVersions(b.version, a.version));
        const silent = versions.find((v) => !v.notes);
        if (silent) throw new Error(`Say what is new under "## ${silent.version}" in its CHANGELOG.md. People read it before they change to that version.`);
        return { theme, text, sha256, versions, isNew: !recorded };
      } catch (e) {
        throw new Error(`themes/${id}: ${(e as Error).message}`);
      }
    }),
  );
}

/** Writes the versions that are new in versions.json. From then on their contents can't change. */
export async function recordThemes(root: string, built: BuiltTheme[]): Promise<void> {
  const all: Versions = Object.fromEntries(built.map((t) => [t.theme.id, Object.fromEntries([...t.versions].reverse().map((v) => [v.version, v.sha256]))]));
  await writeFile(join(root, VERSIONS), `${JSON.stringify(all, null, 2)}\n`);
}
