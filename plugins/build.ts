import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { officialPlugins, officialThemes } from "./official.ts";

// Builds every plugin in this folder, and every report theme in themes/, into
// dist/, which the web app carries with it. Those files are trusted because
// they are part of Flawtrail itself; the two index.json say which exact files
// that are, and what is new in them.

const dist = fileURLToPath(new URL("dist", import.meta.url));
const json = (v: unknown) => `${JSON.stringify(v, null, 1)}\n`;
const [plugins, themes] = [await officialPlugins(), await officialThemes()];
await rm(dist, { recursive: true, force: true });
await mkdir(`${dist}/themes`, { recursive: true });
for (const p of plugins) await writeFile(`${dist}/${p.manifest.id}.json`, p.text);
await writeFile(`${dist}/index.json`, json(plugins.map((p) => ({ id: p.manifest.id, version: p.manifest.version, sha256: p.hash, notes: p.notes }))));
for (const t of themes) await writeFile(`${dist}/themes/${t.theme.id}.json`, t.text);
await writeFile(`${dist}/themes/index.json`, json(themes.map((t) => ({ id: t.theme.id, versions: t.versions }))));
const names = (list: { id: string; version: string }[]) => `${list.length}: ${list.map((x) => `${x.id} ${x.version}`).join(", ")}`;
console.log(`Built plugins, ${names(plugins.map((p) => p.manifest))}\nBuilt themes, ${names(themes.map((t) => t.theme))}`);
