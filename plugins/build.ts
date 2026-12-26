import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildPlugin } from "@flawtrail/plugin-kit/build";

// Builds every plugin in this folder into dist/, which the web app carries
// with it. Those files are trusted because they are part of Flawtrail itself;
// index.json says which exact files that are.

const here = fileURLToPath(new URL(".", import.meta.url));
const dist = `${here}dist`;
const folders = (await readdir(here, { withFileTypes: true })).filter((d) => d.isDirectory() && existsSync(`${here}${d.name}/plugin.json`)).map((d) => d.name).sort();
const built = await Promise.all(
  folders.map(async (folder) => {
    try {
      const p = await buildPlugin(`${here}${folder}`);
      if (p.manifest.id !== folder) throw new Error(`The folder is called ${folder}, but the plugin's id is ${p.manifest.id}.`);
      if (!p.manifest.source?.endsWith(`/plugins/${folder}`)) throw new Error('Say where its code is, as "source" in plugin.json.');
      return p;
    } catch (e) {
      throw new Error(`plugins/${folder}: ${(e as Error).message}`);
    }
  }),
);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
for (const p of built) await writeFile(`${dist}/${p.manifest.id}.json`, p.text);
await writeFile(`${dist}/index.json`, `${JSON.stringify(built.map((p) => ({ id: p.manifest.id, version: p.manifest.version, sha256: p.hash })), null, 1)}\n`);
console.log(`Built ${built.length} plugins: ${built.map((p) => `${p.manifest.id} ${p.manifest.version}`).join(", ")}`);
