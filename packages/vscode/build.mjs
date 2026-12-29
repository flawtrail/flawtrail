// Makes the extension, with the theme kit in it, into one file that VS Code installs:
//
//   node build.mjs      dist/extension, and dist/flawtrail-themes-<version>.vsix of it
//
// The kit has to be built: pnpm --filter @flawtrail/theme-kit build
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { licenses } from "../../scripts/licenses.mjs";
import { onGitHub } from "../../scripts/on-github.mjs";
import { forInstalling, writeVsix } from "./vsix.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "../..");
const kit = join(here, "../theme-kit/dist/package");
const panel = join(here, "../theme-kit/dist/panel");
const out = join(here, "dist/extension");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));

if (![join(kit, "cli.js"), join(panel, "panel.js")].every(existsSync)) throw new Error("The theme kit isn't built. Run: pnpm --filter @flawtrail/theme-kit build");
rmSync(join(here, "dist"), { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const { metafile } = await bundle({
  entryPoints: [join(here, "src/extension.ts")],
  outfile: join(out, "extension.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: ["vscode"],
  mainFields: ["module", "main"],
  minifySyntax: true,
  minifyWhitespace: true,
  metafile: true,
  logLevel: "warning",
});

const manifest = forInstalling(read(join(here, "package.json")));
writeFileSync(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(join(out, "readme.md"), onGitHub(readFileSync(join(here, "README.md"), "utf8"), manifest.repository));
cpSync(join(root, "LICENSE"), join(out, "LICENSE.txt"));
cpSync(join(root, "brand/social/avatar.png"), join(out, manifest.icon));
for (const mark of ["mark-light.svg", "mark-dark.svg"]) cpSync(join(root, "brand/logo", mark), join(out, mark));
for (const file of ["view.svg", "inspected.svg", "css.language.json", "css.grammar.json", "src/start-kit.mjs"]) cpSync(join(here, file), join(out, file.split("/").at(-1)));
cpSync(kit, join(out, "kit"), { recursive: true });
cpSync(panel, join(out, "panel"), { recursive: true });

// The licences of what is in the program ask to come along. The kit has its own list.
const packages = new Set();
for (const file of Object.keys(metafile.inputs)) {
  if (!file.includes("node_modules/")) continue;
  let dir = dirname(join(process.cwd(), file));
  while (!existsSync(join(dir, "package.json")) || !read(join(dir, "package.json")).version) dir = dirname(dir);
  packages.add(dir);
}
writeFileSync(join(out, "THIRD-PARTY-LICENSES.txt"), licenses(packages));

const vsix = join(here, "dist", `${manifest.name}-${manifest.version}.vsix`);
const files = writeVsix(out, vsix);
console.log(`dist/${manifest.name}-${manifest.version}.vsix: ${(statSync(vsix).size / 1024 / 1024).toFixed(1)} MB, ${files.length} files.`);
