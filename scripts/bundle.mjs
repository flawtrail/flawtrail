// Makes the worker and the setup commands into a few plain JavaScript files for
// their Docker images, so those don't carry the workspace and its build tools.
//
//   node scripts/bundle.mjs <folder>
//
// The files keep the depth they have in the repository: the code finds the
// migrations and .env from where it is.
import { build } from "esbuild";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { licenses } from "./licenses.mjs";

const out = resolve(process.argv[2] ?? "bundle");

const options = {
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  outExtension: { ".js": ".mjs" },
  // Some packages in it are CommonJS and ask for Node's own modules with require().
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  metafile: true,
  logLevel: "warning",
};

const results = await Promise.all([
  build({ ...options, entryPoints: { "apps/worker/dist/main": "apps/worker/src/main.ts" }, outdir: out }),
  build({
    ...options,
    entryPoints: {
      "packages/db/dist/seed": "packages/db/src/seed.ts",
      "packages/db/dist/setup/index": "packages/db/src/setup/index.ts",
      "packages/db/dist/setup/admin-password": "packages/db/src/setup/admin-password.ts",
      "packages/db/dist/setup/files-move": "packages/db/src/setup/files-move.ts",
      "packages/db/dist/setup/demo-reset": "packages/db/src/setup/demo-reset.ts",
      "packages/db/dist/setup/backup": "packages/db/src/setup/backup.ts",
    },
    splitting: true,
    chunkNames: "packages/db/dist/setup/[name]-[hash]",
    outdir: out,
  }),
]);

// The licences of what is in there ask to come along.
const packages = new Set();
for (const file of results.flatMap((r) => Object.keys(r.metafile.inputs))) {
  if (!file.includes("node_modules/")) continue;
  let dir = dirname(file);
  while (!existsSync(join(dir, "package.json")) || !JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version) dir = dirname(dir);
  packages.add(dir);
}
writeFileSync(join(out, "THIRD-PARTY-LICENSES.txt"), licenses(packages));
