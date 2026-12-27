import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { catalogProblems, openCatalog, parseCatalog, PUBLIC_CATALOG, signCatalog } from "@flawtrail/plugin-kit/catalog";
import { listFile, nextIssue } from "@flawtrail/plugin-kit/listing";
import { PACKAGE_ENDING } from "@flawtrail/plugin-kit/package";
import { officialPlugins } from "./official.ts";

// Puts the versions of the official plugins that aren't on the signed list yet
// on it, so people get them without a new Flawtrail. Works in a folder with a
// clone of the list's repository; committing and pushing it is up to you. How:
// docs/RELEASING.md.
//
//   pnpm plugins:publish <folder of the list> [--key <file.pem>]

const { positionals: [folder], values: { key } } = parseArgs({ allowPositionals: true, options: { key: { type: "string" } } });
if (!folder) {
  console.error("Which folder has the list? pnpm plugins:publish <folder of the list> [--key <file.pem>]");
  process.exit(1);
}
const at = (...path: string[]) => join(resolve(folder), ...path);
const before = parseCatalog(await readFile(at("catalog.json"), "utf8"));
const list = structuredClone(before);
const files = new Map<string, string>();
for (const p of await officialPlugins()) {
  const { id, version } = p.manifest;
  const listed = list.plugins.find((x) => x.id === id)?.versions.find((v) => v.version === version);
  if (listed) {
    // Its code, its README or what builds it has changed. The version people have stays the one they approved.
    if (listed.sha256 !== p.hash) console.warn(`${id} ${version} is listed with other contents. Raise its version if people should get the change.`);
    continue;
  }
  const file = `plugins/${id}-${version}${PACKAGE_ENDING}`;
  listFile(list, p.text, { file, trust: "official", notes: p.notes });
  files.set(file, p.text);
}

if (files.size || key) {
  const text = nextIssue(list);
  const known = new Map(files);
  for (const p of before.plugins) for (const v of p.versions) known.set(v.file, await readFile(at(v.file), "utf8"));
  for (const t of before.themes) for (const v of t.versions) known.set(v.file, await readFile(at(v.file), "utf8"));
  const problems = catalogProblems(parseCatalog(text), known, before);
  if (problems.length) throw new Error(problems.join("\n"));
  const signature = key && signCatalog(text, await readFile(resolve(key), "utf8"));
  // Signed with a key that no Flawtrail knows, it would be refused by all of them.
  if (signature) openCatalog(text, signature, PUBLIC_CATALOG.keys);
  await mkdir(at("plugins"), { recursive: true });
  for (const [file, contents] of files) await writeFile(at(file), contents);
  await writeFile(at("catalog.json"), text);
  if (signature) await writeFile(at("catalog.json.sig"), signature);
}
console.log(files.size ? `Listed ${[...files.keys()].map((f) => f.slice("plugins/".length, -PACKAGE_ENDING.length)).join(", ")}.` : "Every official plugin is on the list already.");
if (key) console.log(`Signed, and good until ${parseCatalog(await readFile(at("catalog.json"), "utf8")).expires.slice(0, 10)}. Commit catalog.json, catalog.json.sig and plugins/ together.`);
else if (files.size) console.log("The list has to be signed before anybody reads it: run this again with --key.");
