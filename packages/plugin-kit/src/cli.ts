#!/usr/bin/env node
import { existsSync, watch } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildPlugin } from "./build.ts";
import { catalogProblems, newSigningKey, openCatalog, parseCatalog, signCatalog, unlistedThemes, type Catalog, type Trust, TRUST_LEVELS } from "./catalog.ts";
import { emptyCatalog, listFile, nextIssue } from "./listing.ts";
import { needsWords, PLUGIN_ID } from "./manifest.ts";
import { PACKAGE_ENDING } from "./package.ts";
import { PLUGIN_PERMISSIONS } from "./permissions.ts";
import { ALL_TOOL_LEVELS, TOOL_LEVELS, toolName } from "./tools.ts";
import { THEME_ENDING } from "./theme.ts";

const HELP = `Flawtrail plugins

  flawtrail-plugin new <folder>                 start a plugin
  flawtrail-plugin check [folder]               check it, and show what it asks for
  flawtrail-plugin build [folder] [--out dir]   write <id>-<version>${PACKAGE_ENDING}
  flawtrail-plugin build [folder] --watch       build again on every change

For whoever keeps a catalogue of plugins and report themes:

  flawtrail-plugin catalog keygen <file.pem>    make a signing key (keep the file secret)
  flawtrail-plugin catalog add <catalog.json> <file> --trust ${Object.keys(TRUST_LEVELS).join("|")} [--notes text]
                                             (--new-publisher when it went to someone else)
  flawtrail-plugin catalog withdraw <catalog.json> <id> <version> --reason text [--theme]
  flawtrail-plugin catalog sign <catalog.json> --key <file.pem> [--days 90]
  flawtrail-plugin catalog verify <catalog.json> [--before <older list>] [--signed-by <public key>] [--good-for <days>]
                                             check the list against its files, what changed, who signed it, and
                                             that it doesn't run out too soon
`;

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string" }, watch: { type: "boolean" }, trust: { type: "string" }, notes: { type: "string" }, reason: { type: "string" }, key: { type: "string" }, days: { type: "string" }, before: { type: "string" }, "signed-by": { type: "string" }, "good-for": { type: "string" }, name: { type: "string" }, theme: { type: "boolean" }, "new-publisher": { type: "boolean" } },
});
/** Without what a terminal would act on, such as clearing the screen: a plugin from somebody else can have that in its name. */
const plain = (s: string) => `${s.replace(/[^\P{Cc}\n\t]|[\u202a-\u202e\u2066-\u2069]/gu, "")}\n`;
const say = (s: string) => process.stdout.write(plain(s));
const need = (v: string | undefined, what: string): string => {
  if (!v) throw new Error(`Missing: ${what}. Run flawtrail-plugin without anything after it for help.`);
  return v;
};

async function start(folder: string) {
  const dir = resolve(folder);
  const id = basename(dir);
  if (!PLUGIN_ID.test(id)) throw new Error(`"${id}" can't be the plugin's id. Use small letters, digits and dashes.`);
  if (existsSync(dir)) throw new Error(`${dir} already exists.`);
  const name = id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  const files: Record<string, string> = {
    "plugin.json": `${JSON.stringify({ id, name, version: "0.1.0", api: 1, description: "What it does, in one sentence.", publisher: "Your name", license: "MIT", icon: "blocks", permissions: ["read:findings"], actions: [{ id: "hello", label: "Say hello", icon: "blocks", places: ["finding"], who: "view" }] }, null, 2)}\n`,
    "src/server.ts": `import { definePlugin } from "@flawtrail/plugin-kit";

export default definePlugin({
  actions: {
    async hello({ findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      return { message: \`Hello from \${finding.title}\` };
    },
  },
});
`,
    "test/plugin.test.ts": `import { afterAll, expect, it } from "vitest";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";

afterAll(closeSandboxes);

it("says hello", async () => {
  const plugin = await testPlugin(".", { findings: [{ id: "f1", title: "SQL injection" }] });
  expect(await plugin.action("hello", { findingId: "f1" })).toEqual({ message: "Hello from SQL injection" });
});
`,
    "README.md": `# ${name}\n\nWhat it does, what it needs, and how to set it up. Administrators read this before they install it.\n\nShow it too: put a screenshot in this folder, and write \`![What it shows](screenshots/panel.png)\` here. A square drawing called icon.svg beside plugin.json becomes its icon.\n`,
  };
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  say(`Made ${relative(process.cwd(), dir) || dir}. Next: flawtrail-plugin check ${folder}`);
}

const sayRemote = (addresses: string[]) => addresses.length && say(`\nREADME.md has pictures from the internet, and Flawtrail doesn't load those. Save them in the plugin's folder:\n${addresses.map((a) => `  - ${a}`).join("\n")}`);

async function check(folder: string) {
  const { manifest: m, text, hash, remoteImages } = await buildPlugin(folder);
  say(`${m.name} ${m.version} (${m.id}), ${(Buffer.byteLength(text) / 1024).toFixed(0)} kB`);
  say(`SHA-256 ${hash}\n`);
  if (m.minFlawtrail) say(needsWords(m.minFlawtrail));
  say(m.permissions.length ? `It asks to:\n${m.permissions.map((p) => `  - ${PLUGIN_PERMISSIONS[p]}`).join("\n")}` : "It asks for no access to data.");
  say(m.hosts.length ? `It contacts:\n${m.hosts.map((h) => `  - ${h.startsWith("{") ? `the address in the setting "${h.slice(1, -1)}"` : h}`).join("\n")}` : "It contacts nothing outside Flawtrail.");
  for (const level of ALL_TOOL_LEVELS) {
    const tools = m.tools.filter((t) => t.level === level);
    if (tools.length) say(`AI agents may use it to ${TOOL_LEVELS[level].label.toLowerCase()}:\n${tools.map((t) => `  - ${toolName(m.id, t.id)}: ${t.title}`).join("\n")}`);
  }
  sayRemote(remoteImages);
}

async function pack(folder: string) {
  const { manifest: m, text, hash, remoteImages } = await buildPlugin(folder);
  const out = resolve(o.out ?? folder, `${m.id}-${m.version}${PACKAGE_ENDING}`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, text);
  say(`${relative(process.cwd(), out)}  ${hash}`);
  sayRemote(remoteImages);
}

async function build(folder: string) {
  if (!o.watch) return pack(folder);
  const again = () => pack(folder).catch((e: Error) => say(e.message));
  await again();
  let timer: NodeJS.Timeout | undefined;
  watch(resolve(folder), { recursive: true }, (_event, file) => {
    if (!file || file.endsWith(PACKAGE_ENDING) || file.includes("node_modules")) return;
    clearTimeout(timer);
    timer = setTimeout(() => void again(), 100);
  });
}

const readCatalog = async (path: string) => parseCatalog(await readFile(path, "utf8"));
const writeCatalog = async (path: string, c: Catalog) => {
  const text = nextIssue(c, Number(o.days ?? 90));
  await writeFile(path, text);
  return text;
};

async function catalog([what, path, ...rest]: string[]) {
  const file = resolve(need(path, "a file"));
  if (what === "keygen") {
    const { publicKey, privateKey } = newSigningKey();
    await writeFile(file, privateKey, { mode: 0o600, flag: "wx" });
    say(`The secret key is in ${file}. Keep it off servers and out of repositories.\nFlawtrail trusts lists signed with it when PLUGIN_CATALOG_KEYS contains:\n\n${publicKey}`);
  } else if (what === "add") {
    const from = resolve(need(rest[0], "a plugin file"));
    const trust = need(o.trust, "--trust") as Trust;
    if (!Object.hasOwn(TRUST_LEVELS, trust)) throw new Error(`--trust is one of ${Object.keys(TRUST_LEVELS).join(", ")}.`);
    const text = await readFile(from, "utf8");
    const c = existsSync(file) ? await readCatalog(file) : emptyCatalog(o.name);
    const added = listFile(c, text, { file: relative(dirname(file), from).replaceAll("\\", "/"), trust, notes: o.notes, newPublisher: o["new-publisher"] });
    await writeCatalog(file, c);
    say(`Listed ${added.name} ${added.version} as ${trust}. Sign the list next.`);
  } else if (what === "withdraw") {
    const c = await readCatalog(file);
    const v = c[o.theme ? "themes" : "plugins"].find((x) => x.id === rest[0])?.versions.find((x) => x.version === rest[1]);
    if (!v) throw new Error(`That version of a ${o.theme ? "theme" : "plugin"} isn't in the list.${o.theme ? "" : " For a theme, add --theme."}`);
    v.withdrawn = { at: new Date().toISOString(), reason: need(o.reason, "--reason") };
    await writeCatalog(file, c);
    say(`Withdrew ${rest[0]} ${rest[1]}. Sign and publish the list: Flawtrail ${o.theme ? "warns whoever uses the version" : "stops the version"} when it reads it.`);
  } else if (what === "sign") {
    const text = await writeCatalog(file, await readCatalog(file));
    await writeFile(`${file}.sig`, signCatalog(text, await readFile(resolve(need(o.key, "--key")), "utf8")));
    say(`Signed ${basename(file)}. Publish it together with ${basename(file)}.sig.`);
  } else if (what === "verify") {
    const dir = dirname(file);
    const names = (await readdir(dir, { recursive: true })).filter((f) => f.endsWith(PACKAGE_ENDING) || f.endsWith(THEME_ENDING)).map((f) => f.replaceAll("\\", "/"));
    const files = new Map(await Promise.all(names.map(async (f) => [f, await readFile(join(dir, f), "utf8")] as const)));
    const list = await readCatalog(file);
    const problems = catalogProblems(list, files, o.before ? await readCatalog(resolve(o.before)) : undefined);
    if (problems.length) throw new Error(problems.join("\n"));
    if (o["signed-by"]) openCatalog(await readFile(file, "utf8"), await readFile(`${file}.sig`, "utf8").catch(() => ""), [o["signed-by"]]);
    const left = Math.floor((Date.parse(list.expires) - Date.now()) / 86_400_000);
    if (o["good-for"] && left < Number(o["good-for"])) throw new Error(`${basename(file)} is good for ${Math.max(0, left)} more days. Sign it again: after that, nobody is offered anything from it.`);
    say(`${basename(file)} fits its files (${files.size}).`);
    for (const f of unlistedThemes(list, files)) say(`${f} is fine, and waits to be listed: flawtrail-plugin catalog add ${basename(file)} ${f} --trust reviewed`);
  } else throw new Error(`There is no "catalog ${what ?? ""}".`);
}

const [command, ...rest] = positionals;
try {
  if (command === "new") await start(need(rest[0], "a folder"));
  else if (command === "check") await check(rest[0] ?? ".");
  else if (command === "build") await build(rest[0] ?? ".");
  else if (command === "catalog") await catalog(rest);
  else say(HELP);
} catch (e) {
  process.stderr.write(plain((e as Error).message));
  process.exitCode = 1;
}
