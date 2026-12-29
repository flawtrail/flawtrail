// Makes the kit into one npm package that needs nothing else from npm:
//
//   node build.mjs            dist/package, and dist/flawtrail-theme-kit-<version>.tgz of it
//   node build.mjs --pages    only the pages, for running the kit from the source
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { texts } from "@flawtrail/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { build as bundle } from "esbuild";
import { build as buildPages } from "vite";
import { licenses, packagesOf } from "../../scripts/licenses.mjs";
import { onGitHub } from "../../scripts/on-github.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "../..");
const out = join(here, "dist/package");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));

const pagesOnly = process.argv.includes("--pages");
const plugins = () => [...texts("english"), vue(), tailwindcss()];

if (!pagesOnly) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await buildPages({
  configFile: false,
  root: join(here, "page"),
  publicDir: false,
  logLevel: "warn",
  plugins: plugins(),
  build: {
    outDir: join(out, "page"),
    emptyOutDir: true,
    assetsDir: "files",
    modulePreload: { polyfill: false },
    // A page of this kit is on the same computer: one large file is as good as ten small ones.
    chunkSizeWarningLimit: 5000,
    rollupOptions: { input: { index: join(here, "page/index.html"), print: join(here, "page/print.html") } },
  },
});
cpSync(join(root, "apps/web/public/favicon.svg"), join(out, "page/favicon.svg"));
if (pagesOnly) process.exit();

// The inspector for a panel of VS Code. It goes into the extension and not into this package.
await buildPages({
  configFile: false,
  root: join(here, "page"),
  publicDir: false,
  logLevel: "warn",
  plugins: plugins(),
  build: {
    outDir: join(here, "dist/panel"),
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 5000,
    rollupOptions: { input: join(here, "page/panel.ts"), output: { entryFileNames: "panel.js", assetFileNames: "panel.[ext]" } },
  },
});

const { metafile } = await bundle({
  entryPoints: [join(here, "src/cli.ts")],
  outfile: join(out, "cli.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  minifySyntax: true,
  minifyWhitespace: true,
  metafile: true,
  logLevel: "warning",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: '#!/usr/bin/env node\nimport { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
});

// The fixed texts of reports in every language, where the code looks for them (packages/i18n/src/files.ts).
for (const language of readdirSync(join(root, "locales"), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("."))) {
  const texts = join(root, "locales", language.name, "reports.json");
  if (!existsSync(texts)) continue;
  mkdirSync(join(out, "locales", language.name), { recursive: true });
  cpSync(texts, join(out, "locales", language.name, "reports.json"));
}
cpSync(join(root, "themes"), join(out, "themes"), { recursive: true });
cpSync(join(here, "schemas"), join(out, "schemas"), { recursive: true });
cpSync(join(root, "LICENSE"), join(out, "LICENSE"));

const { version, description, license } = read(join(here, "package.json"));
const repository = { type: "git", url: "git+https://github.com/flawtrail/flawtrail.git", directory: "packages/theme-kit" };
writeFileSync(join(out, "README.md"), onGitHub(readFileSync(join(root, "docs/THEME-KIT.md"), "utf8"), { ...repository, directory: "docs" }));
writeFileSync(
  join(out, "package.json"),
  `${JSON.stringify({ name: "@flawtrail/theme-kit", version, description, keywords: ["pentest", "report", "theme", "pdf", "docx", "flawtrail"], license, homepage: "https://flawtrail.com/docs/theme-kit", repository, bugs: "https://github.com/flawtrail/flawtrail/issues", publishConfig: { access: "public" }, type: "module", bin: { "flawtrail-theme": "cli.js" }, engines: { node: ">=22.18" } }, null, 2)}\n`,
);

// The licences of what is in the program and in the pages ask to come along.
const packages = packagesOf(here);
for (const file of Object.keys(metafile.inputs)) {
  if (!file.includes("node_modules/")) continue;
  let dir = dirname(join(process.cwd(), file));
  while (!existsSync(join(dir, "package.json")) || !read(join(dir, "package.json")).version) dir = dirname(dir);
  packages.add(dir);
}
writeFileSync(join(out, "THIRD-PARTY-LICENSES.txt"), licenses(packages));

const npm = process.platform === "win32" ? ["cmd.exe", ["/d", "/s", "/c", "npm"]] : ["npm", []];
const [{ filename, size, unpackedSize }] = JSON.parse(execFileSync(npm[0], [...npm[1], "pack", "--json", "--pack-destination", join(here, "dist")], { cwd: out, encoding: "utf8" }));
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
console.log(`dist/${filename}: ${mb(size)}, ${mb(unpackedSize)} unpacked. The program is ${mb(statSync(join(out, "cli.js")).size)}.`);
