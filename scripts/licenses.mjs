// The licences of everything an app is built from ask to come along with it.
//
//   node scripts/licenses.mjs <app> <file>     the packages an app depends on, and what those depend on
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const read = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));

/** The files with the licence of a package. Some keep them in a folder. */
function licenceFiles(dir) {
  const named = readdirSync(dir, { withFileTypes: true }).filter((f) => /^(licen[cs]e|copying|notice|ofl)/i.test(f.name) && !/\.[cm]?[jt]s$/.test(f.name));
  return named.flatMap((f) => (f.isDirectory() ? readdirSync(join(dir, f.name), { recursive: true, withFileTypes: true }).filter((g) => g.isFile()).map((g) => join(g.parentPath, g.name)) : [join(dir, f.name)]));
}

/** One text with the name, version and licence of the package in each folder. */
export function licenses(dirs) {
  const texts = [...dirs].map((dir) => {
    const { name, version, license } = read(dir);
    return `${name} ${version} (${license ?? "see below"})\n\n${licenceFiles(dir).map((f) => readFileSync(f, "utf8").trim()).join("\n\n")}`;
  });
  return [...new Set(texts)].sort().join(`\n\n${"-".repeat(80)}\n\n`) + "\n";
}

/** Where a package is that something in `from` asks for, the way Node looks for it. */
function find(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const there = join(dir, "node_modules", name);
    if (existsSync(join(there, "package.json"))) return realpathSync(there);
    if (dirname(dir) === dir) return null;
  }
}

/** The folders of all packages from outside this workspace that end up in an app. */
export function packagesOf(app) {
  const seen = new Set();
  const outside = new Set();
  const visit = (dir) => {
    if (seen.has(dir)) return;
    seen.add(dir);
    const { name, dependencies = {}, optionalDependencies = {}, peerDependencies = {} } = read(dir);
    if (dir.replaceAll("\\", "/").includes("/node_modules/")) outside.add(dir);
    for (const [dep, wanted] of Object.entries({ ...peerDependencies, ...optionalDependencies, ...dependencies })) {
      const there = find(dep, dir);
      if (there) visit(there);
      else if (dependencies[dep] && !optionalDependencies[dep]) throw new Error(`${name} needs ${dep} ${wanted}, which isn't installed.`);
    }
  };
  visit(realpathSync(resolve(app)));
  return outside;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [app, file] = process.argv.slice(2);
  if (!app || !file) {
    console.error("Usage: node scripts/licenses.mjs <app> <file>");
    process.exit(1);
  }
  const packages = packagesOf(app);
  writeFileSync(file, licenses(packages));
  console.log(`The licences of ${packages.size} packages are in ${file}.`);
}
