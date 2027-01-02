import { buildWhiteboards } from "./whiteboards/scripts/pack.ts";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildPlugin, type BuiltPlugin } from "@flawtrail/plugin-kit/build";
import { notesFor } from "@flawtrail/plugin-kit/listing";
import { buildThemes, type BuiltTheme } from "@flawtrail/plugin-kit/theme-folder";

/** Where the report themes that come with Flawtrail are written. */
export const THEMES = fileURLToPath(new URL("../themes", import.meta.url));

/** Every one of them, built. What leaves this computer has to be on record. */
export async function officialThemes(finished = !!process.env.CI): Promise<BuiltTheme[]> {
  const themes = await buildThemes(THEMES);
  const fresh = themes.find((t) => t.isNew);
  if (finished && fresh) throw new Error(`themes/${fresh.theme.id}: version ${fresh.theme.version} isn't in themes/versions.json. Run pnpm themes:record, and commit that file too.`);
  return themes;
}

// Only explicit, reviewed publisher builds run in Node. Uploaded plugins never provide hooks.
const publishers = new Map([["whiteboards", buildWhiteboards]]);

/** Every plugin in this folder, built, with what is new in it. */
export async function officialPlugins(): Promise<(BuiltPlugin & { notes: string })[]> {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const folders = (await readdir(here, { withFileTypes: true })).filter((d) => d.isDirectory() && existsSync(`${here}${d.name}/plugin.json`)).map((d) => d.name).sort();
  return Promise.all(
    folders.map(async (folder) => {
      try {
        const p = await (publishers.get(folder)?.() ?? buildPlugin(here + folder));
        const { id, version, source } = p.manifest;
        if (id !== folder) throw new Error(`The folder is called ${folder}, but the plugin's id is ${id}.`);
        if (!source?.endsWith(`/plugins/${folder}`)) throw new Error('Say where its code is, as "source" in plugin.json.');
        const notes = notesFor(await readFile(`${here}${folder}/CHANGELOG.md`, "utf8").catch(() => ""), version);
        if (!notes) throw new Error(`Say what is new under "## ${version}" in its CHANGELOG.md. People read it before they change to that version.`);
        return { ...p, notes };
      } catch (e) {
        throw new Error(`plugins/${folder}: ${(e as Error).message}`);
      }
    }),
  );
}
