import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildPlugin, type BuiltPlugin } from "@flawtrail/plugin-kit/build";

/** What CHANGELOG.md says about one version: plain text, with a line for each point. */
export function notesFor(changelog: string, version: string): string {
  const [, after = ""] = `\n${changelog.replaceAll("\r\n", "\n")}`.split(`\n## ${version}\n`);
  return after.split("\n## ")[0]!.trim().replace(/([^\n])\n(?![\n-])/g, "$1 ").replace(/ {2,}/g, " ");
}

/** Every plugin in this folder, built, with what is new in it. */
export async function officialPlugins(): Promise<(BuiltPlugin & { notes: string })[]> {
  const here = fileURLToPath(new URL(".", import.meta.url));
  const folders = (await readdir(here, { withFileTypes: true })).filter((d) => d.isDirectory() && existsSync(`${here}${d.name}/plugin.json`)).map((d) => d.name).sort();
  return Promise.all(
    folders.map(async (folder) => {
      try {
        const p = await buildPlugin(`${here}${folder}`);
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
