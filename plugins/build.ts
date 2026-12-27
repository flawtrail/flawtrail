import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { officialPlugins } from "./official.ts";

// Builds every plugin in this folder into dist/, which the web app carries
// with it. Those files are trusted because they are part of Flawtrail itself;
// index.json says which exact files that are, and what is new in them.

const dist = fileURLToPath(new URL("dist", import.meta.url));
const built = await officialPlugins();
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
for (const p of built) await writeFile(`${dist}/${p.manifest.id}.json`, p.text);
await writeFile(`${dist}/index.json`, `${JSON.stringify(built.map((p) => ({ id: p.manifest.id, version: p.manifest.version, sha256: p.hash, notes: p.notes })), null, 1)}\n`);
console.log(`Built ${built.length} plugins: ${built.map((p) => `${p.manifest.id} ${p.manifest.version}`).join(", ")}`);
