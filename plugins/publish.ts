import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { catalogProblems, openCatalog, parseCatalog, PUBLIC_CATALOG, signCatalog } from "@flawtrail/plugin-kit/catalog";
import { compareVersions } from "@flawtrail/plugin-kit";
import { listFile, nextIssue } from "@flawtrail/plugin-kit/listing";
import { PACKAGE_ENDING } from "@flawtrail/plugin-kit/package";
import { THEME_ENDING } from "@flawtrail/plugin-kit/theme";
import { officialPlugins, officialThemes } from "./official.ts";

// Puts the versions of the official plugins and report themes that aren't on
// the signed list yet on it, so people get them without a new Flawtrail. Works
// in a folder with a clone of the list's repository; committing and pushing it
// is up to you. How: docs/RELEASING.md.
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
const names: string[] = [];
const ours = [
  ...(await officialPlugins()).map((p) => ({ kind: "plugins" as const, id: p.manifest.id, version: p.manifest.version, sha256: p.hash, text: p.text, notes: p.notes, ending: PACKAGE_ENDING })),
  ...(await officialThemes(true)).map((t) => ({ kind: "themes" as const, id: t.theme.id, version: t.theme.version, sha256: t.sha256, text: t.text, notes: t.versions[0]!.notes, ending: THEME_ENDING })),
];
for (const { kind, id, version, sha256, text, notes, ending } of ours) {
  const listed = list[kind].find((x) => x.id === id)?.versions.find((v) => v.version === version);
  if (listed) {
    // Its code, its README or what builds it has changed. The version people have stays the one they approved.
    if (listed.sha256 !== sha256) console.warn(`${id} ${version} is listed with other contents. Raise its version if people should get the change.`);
    continue;
  }
  const file = `${kind}/${id}-${version}${ending}`;
  listFile(list, text, { file, trust: "official", notes });
  files.set(file, text);
  names.push(`${id}-${version}`);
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
  for (const folder of ["plugins", "themes"]) await mkdir(at(folder), { recursive: true });
  for (const [file, contents] of files) await writeFile(at(file), contents);
  await writeFile(at("catalog.json"), text);
  if (signature) await writeFile(at("catalog.json.sig"), signature);
}
// The check in the list's repository reads the files with a Flawtrail of its own. An older
// one doesn't know the newest permissions, and would call a plugin that asks for them wrong.
const check = at(".github", "workflows", "check.yml");
const workflow = files.size ? await readFile(check, "utf8").catch(() => "") : "";
const git = (...args: string[]) => execFileSync("git", args, { cwd: import.meta.dirname, encoding: "utf8" }).trim();
const released = workflow && git("describe", "--tags", "--abbrev=0", "--match", "v*").slice(1);
const [pin, reads] = /ref: [0-9a-f]{40} # (\S+)/.exec(workflow) ?? [];
if (pin && reads && compareVersions(released, reads) > 0) {
  await writeFile(check, workflow.replace(pin, `ref: ${git("rev-parse", `v${released}^{commit}`)} # ${released}`));
  console.log(`Its check reads the files with ${released} from now on, not ${reads}. Commit .github/workflows/check.yml too.`);
}
console.log(files.size ? `Listed ${names.join(", ")}.` : "Every official plugin and theme is on the list already.");
if (key) console.log(`Signed, and good until ${parseCatalog(await readFile(at("catalog.json"), "utf8")).expires.slice(0, 10)}. Commit catalog.json, catalog.json.sig, plugins/ and themes/ together.`);
else if (files.size) console.log("The list has to be signed before anybody reads it: run this again with --key.");
