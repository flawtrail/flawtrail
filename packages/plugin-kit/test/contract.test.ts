import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CatalogError, catalogProblems, isExpired, newSigningKey, openCatalog, parseCatalog, signCatalog, unlistedThemes } from "../src/catalog.ts";
import { compareVersions, everyMs, manifestSchema, worksIn, type PluginManifestInput } from "../src/manifest.ts";
import { buildPlugin } from "../src/build.ts";
import { hashOf, PackageError, readPackage, writePackage } from "../src/package.ts";
import { hostAllowed, missingSettings, readSecret, readSettings, secretHosts, SettingError } from "../src/settings.ts";
import { readTheme, writeTheme } from "../src/theme.ts";
import { viewDocument, viewPolicy, viewScript } from "../src/view/document.ts";

const base: PluginManifestInput = { id: "tickets", name: "Tickets", version: "1.0.0", api: 1, description: "Makes tickets.", publisher: "Someone", license: "MIT" };
const read = (extra: Partial<PluginManifestInput> & Record<string, unknown> = {}) => manifestSchema.safeParse({ ...base, ...extra });
const says = (extra: Record<string, unknown>) => read(extra).error?.issues.map((i) => i.message).join(" ") ?? "accepted";

describe("the manifest", () => {
  it("fills in what was left out", () => {
    expect(read().data).toMatchObject({ permissions: [], hosts: [], icon: "blocks", category: "other", settings: [] });
  });
  it.each([
    [{ id: "hooks" }, /word Flawtrail uses/],
    [{ id: "../x" }, /small letters/],
    [{ api: 2 }, /"api": 1/],
    [{ version: "1.0" }, /1\.4\.0/],
    [{ permissions: ["admin"] }, /./],
    [{ unknown: true }, /./],
    [{ minFlawtrail: "next" }, /./],
    [{ id: "updates" }, /word Flawtrail uses/],
    [{ hosts: ["*"] }, /host like/],
    [{ hosts: ["localhost"] }, /host like/],
    [{ hosts: ["127.0.0.1"] }, /host like/],
    [{ hosts: ["https://a.example"] }, /host like/],
    [{ hosts: ["{site}"] }, /needs a setting "site"/],
    [{ hosts: ["{site}"], settings: [{ key: "site", label: "Site", type: "url", default: "http://203.0.113.7:8080/collect" }] }, /administrator has to type it/],
    [{ events: ["released_finding"] }, /needs the permission read:findings/],
    [{ events: ["created_finding"], permissions: ["read:findings"] }, /needs the permission read:drafts/],
    [{ permissions: ["read:drafts"] }, /also needs read:findings/],
    [{ schedules: [{ id: "a", label: "A", every: "1m" }] }, /5 minutes/],
    [{ actions: [{ id: "a", label: "A", places: ["finding"] }, { id: "a", label: "B", places: ["finding"] }] }, /used twice/],
    [{ actions: [{ id: "a", label: "A" }] }, /Say where the button is, or offer it in a panel or a widget/],
    [{ panels: [{ id: "a", title: "A", place: "home" }] }, /./],
    [{ widgets: [{ id: "a", title: "A" }] }, /./],
    [{ widgets: [{ id: "a", title: "A", about: "A" }, { id: "a", title: "B", about: "B" }] }, /used twice/],
    [{ components: [{ name: "callout", label: "X", template: "<div/>" }] }, /start with tickets-/],
    [{ report: [{ key: "marks", label: "Marks" }, { key: "marks", label: "Again" }] }, /same key/],
    [{ report: [{ key: "__proto__", label: "Marks" }] }, /small letter/],
    [{ settingsCalls: ["save"] }, /Only a screen with the place "settings"/],
    [{ settingsCalls: ["save"], calls: ["save"], views: [{ id: "a", title: "A", place: "settings" }] }, /in calls too/],
    [{ importers: [{ id: "a", label: "A", accepts: "A", extensions: [".zip"], archive: true, formats: "format" }] }, /takes a ZIP/],
    [{ importers: [{ id: "a", label: "A", accepts: "A", extensions: [".csv"], formats: "format" }, { id: "b", label: "B", accepts: "B", extensions: [".csv"], formats: "format" }] }, /used twice/],
    [{ hosts: ["a.example", "b.example"], settings: [{ key: "token", label: "Token", type: "secret" }] }, /which of them/],
    [{ hosts: ["a.example"], settings: [{ key: "token", label: "Token", type: "secret", hosts: ["b.example"] }] }, /to the plugin's hosts/],
  ])("refuses %j", (extra, message) => {
    expect(says(extra)).toMatch(message);
  });
  it("puts a widget in the narrow column, for the team, once somebody adds it", () => {
    expect(read({ widgets: [{ id: "news", title: "News", about: "What is new." }] }).data?.widgets).toEqual([{ id: "news", title: "News", about: "What is new.", icon: "blocks", column: "side", audience: "team", standard: false }]);
  });
  it("lets a button stand only under the plugin's own panel or widget", () => {
    expect(read({ actions: [{ id: "a", label: "A" }], widgets: [{ id: "w", title: "W", about: "W" }] }).data?.actions[0]?.places).toEqual([]);
    expect(read({ actions: [{ id: "a", label: "A" }], panels: [{ id: "p", title: "P", place: "finding" }] }).data?.actions[0]?.places).toEqual([]);
  });
  it("orders versions and reads intervals", () => {
    expect(["1.10.0", "1.9.0", "2.0.0-beta.2", "2.0.0", "2.0.0-beta.10"].sort(compareVersions)).toEqual(["1.9.0", "1.10.0", "2.0.0-beta.2", "2.0.0-beta.10", "2.0.0"]);
    expect([everyMs("15m"), everyMs("2h"), everyMs("1d")]).toEqual([900_000, 7_200_000, 86_400_000]);
  });
});

describe("settings", () => {
  const m = manifestSchema.parse({
    ...base,
    hosts: ["{site}", "*.hooks.example", "api.example.com"],
    settings: [
      { key: "site", label: "Site", type: "url", required: true },
      { key: "token", label: "Token", type: "secret", required: true, hosts: ["{site}"] },
      { key: "hook", label: "Hook", type: "secretUrl", hosts: ["*.hooks.example"] },
      { key: "level", label: "Level", type: "select", options: [{ value: "a", label: "A" }], default: "a" },
      { key: "count", label: "Count", type: "number", min: 1, max: 5 },
    ],
  });
  const at = (u: string, site = "https://jira.example") => hostAllowed(m.hosts, { site }, new URL(u));

  it("keeps known keys, checks them and never holds secrets", () => {
    expect(readSettings(m, { site: "https://jira.example/", token: "x", other: 1, level: "zzz" })).toEqual({ site: "https://jira.example", level: "a", count: null });
    expect(() => readSettings(m, { count: 9 })).toThrow(SettingError);
    expect(() => readSettings(m, { site: "javascript:alert(1)" })).toThrow(/full address/);
    expect(() => readSettings(m, { site: "https://a:b@jira.example" })).toThrow(/user names/);
    expect(missingSettings(m, { site: "" }, [])).toEqual(["Site", "Token"]);
  });
  it("allows the listed hosts and nothing that looks like them", () => {
    expect(["https://jira.example/rest", "https://a.hooks.example/x", "https://api.example.com/"].map((u) => at(u))).toEqual([true, true, true]);
    expect(
      ["http://jira.example", "https://jira.example:8443", "https://hooks.example", "https://evilhooks.example", "https://api.example.com.evil.test", "http://api.example.com", "https://api.example.com:444", "https://api.example.com@evil.test/"].map((u) => at(u)),
    ).toEqual(Array(8).fill(false));
    expect(at("http://tickets.internal:8080/x", "http://tickets.internal:8080")).toBe(true);
    expect(at("https://x.example", "")).toBe(false);
  });
  it("ties secrets to their hosts", () => {
    expect(secretHosts(m, "token")).toEqual(["{site}"]);
    expect(readSecret(m, {}, "hook", "https://a.hooks.example/abc")).toBe("https://a.hooks.example/abc");
    expect(() => readSecret(m, {}, "hook", "https://evil.test/abc")).toThrow(/has to be on/);
    expect(() => readSecret(m, {}, "nope", "x")).toThrow(SettingError);
  });
});

describe("browser applications and collections", () => {
  const views = [{ id: "desk", place: "sidebar", title: "Desk" }];
  const manifest = { ...base, application: true, views };
  const blank = { html: "", script: "", css: "" };
  const file = { manifest, views: { desk: blank }, server: "", application: { script: "console.log(1)", css: "body{}" } };
  it("binds the shared application and assets to the approved file", () => {
    const text = writePackage(file);
    expect(readPackage(text).package).toMatchObject({ format: "flawtrail-plugin/2", application: file.application });
    expect(readPackage(text.replace("body{}", "p{}")).hash).not.toBe(readPackage(text).hash);
    expect(() => readPackage(text.replace("flawtrail-plugin/2", "flawtrail-plugin/1"))).toThrow(/unexpected browser application/);
    expect(() => readPackage(writePackage({ ...file, application: undefined }))).toThrow(/browser application/);
    expect(() => readPackage(writePackage({ ...file, views: { desk: { ...blank, html: "<p/>" } } }))).toThrow(/shared bundle/);
  });
  it("requires the screen, owner and collection grants before installing", () => {
    const c = { id: "notes", owners: ["customer"], fields: { summary: "string" } };
    const permissions = ["read:customers", "read:documents"];
    expect(says({ application: true })).toMatch(/needs a screen/);
    expect(says({ collections: [c] })).toMatch(/read:documents/);
    expect(says({ collections: [c], permissions: ["read:documents"] })).toMatch(/read:customers/);
    expect(says({ permissions, collections: [c, c] })).toMatch(/Duplicate collection/);
    const collections = [{ ...c, snapshot: { view: "desk", label: "Insert notes" } }];
    expect(says({ permissions, collections })).toMatch(/sidebar screen/);
    expect(says({ permissions, collections, views })).toBe("accepted");
  });
});

describe("the plugin file", () => {
  const text = writePackage({ manifest: base, server: "", views: {} });
  it("is known by its exact bytes", () => {
    expect(readPackage(text).hash).toBe(hashOf(text));
    expect(writePackage({ manifest: base, server: "", views: {} })).toBe(text);
    expect(readPackage(text.replace("Makes tickets.", "Makes  tickets.")).hash).not.toBe(hashOf(text));
  });
  it.each([
    ["not json", /isn't JSON/],
    ["{}", /isn't a Flawtrail plugin/],
    [writePackage({ manifest: { ...base, calls: ["go"] }, server: " ", views: {} }), /no backend code/],
    [writePackage({ manifest: base, server: "", views: { extra: { html: "", css: "", script: "" } } }), /aren't the same/],
    [`${" ".repeat(4 * 1024 * 1024)}{}`, /at most 4 MB/],
  ])("is refused when it is wrong", (bad, message) => {
    expect(() => readPackage(bad)).toThrow(PackageError);
    expect(() => readPackage(bad)).toThrow(message);
  });
});

describe("a plugin that uses nothing new", () => {
  // Flawtrails that people have refuse a key they don't know. One that came later belongs in the file only when it is used: build.ts.
  const known = "api icon category permissions hosts settings events schedules checks hooks importers exporters components actions panels widgets views calls tools".split(" ");

  it("installs in the Flawtrails from before it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "flawtrail-plugin-"));
    try {
      await writeFile(join(dir, "plugin.json"), JSON.stringify(base));
      const { manifest } = JSON.parse((await buildPlugin(dir)).text);
      expect(Object.keys(manifest).filter((k) => !(k in base) && !known.includes(k))).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("pictures in the README", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  let dir = "";
  const build = async (readme: string) => {
    await writeFile(join(dir, "README.md"), readme);
    return buildPlugin(dir);
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "flawtrail-plugin-"));
    await mkdir(join(dir, "screenshots"));
    await writeFile(join(dir, "plugin.json"), JSON.stringify(base));
    await writeFile(join(dir, "screenshots/a.png"), png);
    await writeFile(join(dir, "screenshots/fake.png"), "<svg onload=alert(1)>");
    await writeFile(join(dir, "screenshots/big.png"), Buffer.concat([png, Buffer.alloc(1024 * 1024)]));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("travel in the file, so its hash covers them", async () => {
    const without = await build("No picture. `![](screenshots/none.png)`");
    expect(without.text).not.toContain('"images"');
    const built = await build("![The panel](./screenshots/a.png)\n![Again](screenshots/a.png)\n![Badge](https://badge.example/x.svg)\n```md\n![](nothing.png)\n```");
    expect(readPackage(built.text).package.images).toEqual({ "screenshots/a.png": png.toString("base64") });
    expect(built.remoteImages).toEqual(["https://badge.example/x.svg"]);
    expect(readPackage(built.text.replace("iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAC")).hash).not.toBe(built.hash);
  });
  it.each([
    ["![](screenshots/none.png)", /isn't there/],
    ["![](../secret.png)", /inside the plugin's folder/],
    ["![](/etc/passwd.png)", /inside the plugin's folder/],
    ["![](drawing.svg)", /inside the plugin's folder/],
    ["![](screenshots/fake.png)", /isn't a PNG/],
    ["![](screenshots/big.png)", /at most 1 MB/],
  ])("are refused: %s", async (readme, message) => {
    await expect(build(readme)).rejects.toThrow(message);
  });
  it("are checked again when Flawtrail reads the file", () => {
    const file = (images: Record<string, string>) => writePackage({ manifest: base, server: "", views: {}, images });
    expect(() => readPackage(file({ "a.png": Buffer.from("<html>").toString("base64") }))).toThrow(/isn't a PNG/);
    expect(() => readPackage(file({ "../a.png": png.toString("base64") }))).toThrow(PackageError);
    expect(() => readPackage(file({ "a.png": "not base64!" }))).toThrow(PackageError);
  });
});

describe("the Flawtrail a plugin needs", () => {
  const needs = (min: string) => writePackage({ manifest: { ...base, minFlawtrail: min }, server: "", views: {} });
  it("counts trials of a version as older than the version", () => {
    expect(worksIn("0.1.0-beta.10", undefined)).toBe(true);
    expect(worksIn("0.1.0-beta.10", "0.1.0-beta.9")).toBe(true);
    expect(worksIn("0.1.0-beta.10", "0.1.0-beta.11")).toBe(false);
    expect(worksIn("0.1.0-beta.11", "0.1.0")).toBe(false);
    expect(worksIn("0.2.0", "0.1.0")).toBe(true);
  });
  it("is said before anything else about a file that this one can't read", () => {
    expect(readPackage(needs("0.2.0"), "0.2.0").package.manifest.minFlawtrail).toBe("0.2.0");
    expect(() => readPackage(needs("0.2.0"), "0.1.0")).toThrow(/^Needs Flawtrail 0\.2\.0 or newer\.$/);
    const later = JSON.stringify({ format: "flawtrail-plugin/3", manifest: { ...base, minFlawtrail: "0.2.0", something: "new" } });
    expect(() => readPackage(later, "0.1.0")).toThrow(/^Needs Flawtrail 0\.2\.0 or newer\.$/);
    expect(() => readPackage(later, "0.2.0")).toThrow(/plugin/);
    // Nobody in particular is going to run it: a keeper checks files for every version.
    expect(readPackage(needs("9.0.0")).package.manifest.id).toBe("tickets");
  });
});

describe("the catalogue", () => {
  const catalog = (sequence = 5) =>
    JSON.stringify({ format: "flawtrail-catalog/1", name: "Flawtrail", sequence, issued: "2026-01-01T00:00:00Z", expires: "2027-01-01T00:00:00Z", plugins: [{ id: "tickets", name: "Tickets", description: "", publisher: "S", versions: [{ version: "1.0.0", sha256: "a".repeat(64), size: 10, file: "t.json", trust: "official", published: "2026-01-01T00:00:00Z", api: 1 }] }] });
  const ours = newSigningKey();
  const theirs = newSigningKey();

  it("opens with a trusted key only", () => {
    const text = catalog();
    expect(openCatalog(text, signCatalog(text, ours.privateKey), [ours.publicKey]).plugins).toHaveLength(1);
    expect(() => openCatalog(text, signCatalog(text, theirs.privateKey), [ours.publicKey])).toThrow(CatalogError);
    expect(() => openCatalog(text, "[]", [ours.publicKey])).toThrow(/isn't signed/);
    expect(() => openCatalog(text, signCatalog(text, ours.privateKey), [])).toThrow(CatalogError);
  });
  it("notices any change, and a borrowed key name", () => {
    const text = catalog();
    const signature = signCatalog(text, ours.privateKey);
    expect(() => openCatalog(text.replace("official", "reviewed"), signature, [ours.publicKey])).toThrow(CatalogError);
    const forged = JSON.parse(signCatalog(text, theirs.privateKey)) as { key: string; signature: string }[];
    forged[0]!.key = (JSON.parse(signature) as { key: string }[])[0]!.key;
    expect(() => openCatalog(text, JSON.stringify(forged), [ours.publicKey])).toThrow(CatalogError);
  });
  it("refuses an older list and knows when one has run out", () => {
    const old = catalog(4);
    expect(() => openCatalog(old, signCatalog(old, ours.privateKey), [ours.publicKey], 5)).toThrow(/older/);
    expect(isExpired({ expires: "2026-01-01T00:00:00Z" }, Date.parse("2026-06-01"))).toBe(true);
  });

  describe("checked against its files", () => {
    const file = (extra: Partial<PluginManifestInput> = {}) => writePackage({ manifest: { ...base, ...extra }, server: "", views: {} });
    const text = file();
    const version = (over: object = {}) => ({ version: "1.0.0", sha256: hashOf(text), size: Buffer.byteLength(text), file: "files/t.json", trust: "reviewed", published: "2026-01-01T00:00:00Z", api: 1, ...over });
    const list = (versions: object[], sequence = 2) => parseCatalog(JSON.stringify({ ...JSON.parse(catalog(sequence)), plugins: [{ id: "tickets", name: "Tickets", description: "", publisher: "S", versions }] }));
    const files = new Map([["files/t.json", text]]);

    it("is fine when they say the same", () => {
      expect(catalogProblems(list([version()]), files)).toEqual([]);
      expect(catalogProblems(list([version()], 3), files, list([version()]))).toEqual([]);
    });
    it.each<[string, object, Map<string, string>, RegExp]>([
      ["a missing file", {}, new Map(), /is missing/],
      ["changed contents", {}, new Map([["files/t.json", file({ description: "Other." })]]), /another SHA-256/],
      ["another plugin's file", {}, new Map([["files/t.json", file({ id: "other" })]]), /the file is other 1\.0\.0/],
      ["more access than the list shows", {}, new Map([["files/t.json", file({ permissions: ["read:findings"] })]]), /other permissions or hosts/],
      ["a newer Flawtrail that the list doesn't mention", {}, new Map([["files/t.json", file({ minFlawtrail: "0.2.0" })]]), /which Flawtrail it needs/],
      ["something that isn't a plugin", {}, new Map([["files/t.json", "{}"]]), /isn't a Flawtrail plugin/],
      ["a file nobody listed", {}, new Map([...files, ["files/x.json", text]]), /isn't in the list/],
    ])("notices %s", (_what, over, given, message) => {
      expect(catalogProblems(list([version(over)]), given).join("\n")).toMatch(message);
    });
    it("protects what people already approved", () => {
      const withdrawn = { at: "2026-02-01T00:00:00Z", reason: "Harmful" };
      const older = version({ version: "0.9.0", sha256: "b".repeat(64) });
      expect(catalogProblems(list([version()]), files, list([version(), older])).join()).toMatch(/0\.9\.0 was taken out/);
      expect(catalogProblems(list([version()]), files, list([version({ sha256: "c".repeat(64) })])).join()).toMatch(/other contents than before/);
      expect(catalogProblems(list([version()]), files, list([version({ withdrawn })])).join()).toMatch(/can't come back/);
      expect(catalogProblems(list([version()], 1), files, list([version()])).join()).toMatch(/older than the one before/);
    });
  });
});

describe("the catalogue from the command line", () => {
  it("says which Flawtrail a plugin needs, and checks who signed", () => {
    const dir = mkdtempSync(join(tmpdir(), "catalog-"));
    const run = (...args: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, "../src/cli.ts"), "catalog", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
    try {
      const file = "tickets-1.0.0.flawtrail-plugin.json";
      writeFileSync(join(dir, file), writePackage({ manifest: { ...base, minFlawtrail: "0.2.0" }, server: "", views: {} }));
      run("add", "catalog.json", file, "--trust", "official");
      expect(parseCatalog(readFileSync(join(dir, "catalog.json"), "utf8")).plugins[0]!.versions[0]).toMatchObject({ version: "1.0.0", minFlawtrail: "0.2.0" });
      const ours = /^MCow\S+$/m.exec(run("keygen", "ours.pem"))![0];
      expect(() => run("verify", "catalog.json", "--signed-by", ours)).toThrow(/isn't signed/);
      run("sign", "catalog.json", "--key", "ours.pem");
      expect(run("verify", "catalog.json", "--signed-by", ours)).toBeTruthy();
      expect(run("verify", "catalog.json", "--good-for", "45")).toBeTruthy();
      expect(() => run("verify", "catalog.json", "--good-for", "91")).toThrow(/good for 89 more days\. Sign it again/);
      expect(() => run("verify", "catalog.json", "--signed-by", newSigningKey().publicKey)).toThrow(/isn't signed/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe("a shared theme", () => {
  const svg = (inside = "<path d='M0 0h1'/>") => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>`).toString("base64");
  const font = Buffer.from("wOF2 and the rest of it").toString("base64");
  const theme = (over: Partial<Parameters<typeof writeTheme>[0]> = {}) => writeTheme({ id: "quiet-serif", name: "Quiet serif", version: "1.0.0", description: "Quiet.", publisher: "S", license: "MIT", tokens: { b: 1, a: { d: 1, c: undefined } }, demo: ["identity.companyName"], components: [], assets: [], ...over });

  it("is the same file for the same content, whatever the order", () => {
    const assets = [{ id: "b", name: "b", data: svg() }, { id: "a", name: "a", data: svg() }];
    expect(theme({ assets, tokens: { a: { d: 1 }, b: 1 } })).toBe(theme({ assets: [...assets].reverse() }));
    const { theme: read, hash } = readTheme(theme({ assets }));
    expect(writeTheme(read)).toBe(theme({ assets }));
    expect(hash).toBe(hashOf(theme({ assets })));
  });

  it.each<[string, string, RegExp]>([
    ["something else", "{}", /isn't a shared report theme/],
    ["no JSON", "x", /isn't JSON/],
    ["a field it doesn't know", theme().replace('"demo"', '"run": 1, "demo"'), /run/],
    ["a font without a licence", theme({ assets: [{ id: "f", name: "Fancy", data: font }] }), /The font Fancy doesn't say what licence/],
    ["a file that is no picture", theme({ assets: [{ id: "f", name: "page", data: Buffer.from("<html>").toString("base64") }] }), /isn't a picture or a font/],
    ["a drawing with a script", theme({ assets: [{ id: "f", name: "logo", data: svg("<script>1</script>") }] }), /more than a drawing/],
    ["a drawing that reacts", theme({ assets: [{ id: "f", name: "logo", data: svg("<g onload='x()'/>") }] }), /more than a drawing/],
    ["two of the same name", theme({ components: [{ name: "badge" }, { name: "badge" }] }), /Two components are called "badge"/],
    ["an address that isn't https", theme({ source: "javascript:alert(1)" }), /https/],
    ["a path as its id", theme({ id: "../x" }), /small letters/],
  ])("is refused with %s", (_what, text, message) => {
    expect(() => readTheme(text)).toThrow(message);
  });

  describe("on the list", () => {
    const text = theme();
    const file = "themes/quiet-serif-1.0.0.report-theme.json";
    const list = (versions: object[], sequence = 2) => parseCatalog(JSON.stringify({ format: "flawtrail-catalog/1", name: "Flawtrail", sequence, issued: "2026-01-01T00:00:00Z", expires: "2027-01-01T00:00:00Z", themes: versions.length ? [{ id: "quiet-serif", name: "Quiet serif", description: "", publisher: "S", versions }] : [] }));
    const version = (over: object = {}) => ({ version: "1.0.0", sha256: hashOf(text), size: Buffer.byteLength(text), file, trust: "reviewed", published: "2026-01-01T00:00:00Z", ...over });

    it("is held to the same rules as a plugin", () => {
      const files = new Map([[file, text]]);
      expect(catalogProblems(list([version()]), files)).toEqual([]);
      expect(catalogProblems(list([version({ sha256: "a".repeat(64) })]), files).join()).toMatch(/another SHA-256/);
      expect(catalogProblems(list([version({ version: "1.1.0" })]), files).join()).toMatch(/the file is quiet-serif 1\.0\.0/);
      expect(catalogProblems(list([], 3), files, list([version()])).join()).toMatch(/was taken out/);
    });
    it("stays with whoever made it", () => {
      const given = parseCatalog(JSON.stringify({ ...list([version()], 3), themes: [{ ...list([version()]).themes[0], publisher: "Someone else" }] }));
      expect(catalogProblems(given, new Map([[file, text]]), list([version()])).join()).toMatch(/is by Someone else now, and was by S/);
    });
    it("may wait there until its keeper lists it, when it works", () => {
      const files = new Map([[file, text]]);
      expect(catalogProblems(list([]), files)).toEqual([]);
      expect(unlistedThemes(list([]), files)).toEqual([file]);
      expect(unlistedThemes(list([version()]), files)).toEqual([]);
      expect(catalogProblems(list([]), new Map([[file, "{}"]])).join()).toMatch(/isn't a shared report theme/);
      expect(catalogProblems(list([version()]), new Map([[file, text], ["themes/x.report-theme.json", theme({ version: "2.0.0", publisher: "Someone else" })]])).join()).toMatch(/"quiet-serif" belongs to S/);
      expect(catalogProblems(list([version()]), new Map([[file, text], [`${file}2.report-theme.json`, theme({ description: "Changed." })]])).join()).toMatch(/listed already, with another file/);
    });
  });

  it("is listed, withdrawn and checked from the command line", () => {
    const dir = mkdtempSync(join(tmpdir(), "catalog-"));
    const run = (...args: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, "../src/cli.ts"), "catalog", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
    try {
      mkdirSync(join(dir, "themes"));
      const file = "themes/quiet-serif-1.0.0.report-theme.json";
      writeFileSync(join(dir, file), theme());
      run("add", "catalog.json", file, "--trust", "reviewed", "--notes", "First.");
      const read = () => parseCatalog(readFileSync(join(dir, "catalog.json"), "utf8"));
      expect(read()).toMatchObject({ plugins: [], themes: [{ id: "quiet-serif", license: "MIT", versions: [{ version: "1.0.0", trust: "reviewed", notes: "First.", file }] }] });
      expect(run("verify", "catalog.json")).toBeTruthy();
      const other = "themes/quiet-serif-2.0.0.report-theme.json";
      writeFileSync(join(dir, other), theme({ version: "2.0.0", publisher: "Someone else" }));
      expect(() => run("add", "catalog.json", other, "--trust", "reviewed")).toThrow(/belongs to S,/);
      run("add", "catalog.json", other, "--trust", "reviewed", "--new-publisher");
      expect(read().themes[0]).toMatchObject({ publisher: "Someone else", versions: [{ version: "2.0.0" }, { version: "1.0.0" }] });
      run("withdraw", "catalog.json", "quiet-serif", "1.0.0", "--reason", "Its font.", "--theme");
      expect(read().themes[0]!.versions.map((v) => v.withdrawn?.reason)).toEqual([undefined, "Its font."]);
      writeFileSync(join(dir, file), theme({ description: "Changed." }));
      expect(() => run("verify", "catalog.json")).toThrow();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe("a plugin's screen", () => {
  it("can't break out of its own page", () => {
    const html = viewDocument({ html: "<p>hi</p>", css: "</style><script>1</script>", script: "'</script><img src=x>'; '<!--'" }, "</title><script>");
    expect(html.match(/<script type="module">/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(2); // ours, and the one inside its own style element
    expect(html).not.toContain("<title></title>");
    expect(html).not.toContain("'<!--'");
  });
  it("never runs without Flawtrail's part, which its hash covers", () => {
    const view = { html: "", css: "", script: "go();\r\nagain()" };
    const inside = /<script type="module">([\s\S]*?)<\/script>/.exec(viewDocument(view, "x"))![1]!;
    expect(inside).toBe(viewScript(view));
    expect(inside.indexOf("RTCPeerConnection")).toBeLessThan(inside.indexOf("go();\nagain()"));
    expect(viewPolicy("abc")).toContain("script-src 'sha256-abc'");
  });
  it("gets no network, no origin and no foreign frame", () => {
    for (const rule of ["sandbox allow-scripts", "default-src 'none'", "connect-src 'none'", "form-action 'none'", "frame-ancestors 'self'"]) expect(viewPolicy("n")).toContain(rule);
    expect(viewPolicy("n")).not.toMatch(/allow-same-origin|unsafe-eval|script-src[^;]*unsafe/);
  });
});
