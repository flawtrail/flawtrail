import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { catalogProblems, parseCatalog } from "../src/catalog.ts";
import { emptyCatalog, listFile } from "../src/listing.ts";
import { themeFromFiles } from "../src/theme-files.ts";
import { buildThemes, recordThemes } from "../src/theme-folder.ts";
import { readTheme, writeTheme } from "../src/theme.ts";

// Themes as folders, and the rule that a version is one file for good.

const OURS = join(import.meta.dirname, "../../../themes");
const about = { id: "quiet", name: "Quiet", version: "1.0.0", description: "Calm.", publisher: "Fjord Studio", license: "MIT", demo: ["identity.companyName"], values: { colors: { primary: "#123456" } } };
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').toString("base64");

describe("a theme in a folder", () => {
  it("becomes its values, code, components and files", () => {
    const t = themeFromFiles({
      "theme.json": JSON.stringify({ ...about, minFlawtrail: "0.1.0-beta.12", assets: [{ id: "wave", name: "Wave", file: "assets/wave.svg" }] }),
      "templates/document.vue": "<div />",
      "styles.css": ".a { color: red; }",
      "settings.json": '{ "groups": [] }',
      "components/quiet-stamp/component.json": '{ "label": "Stamp", "args": [] }',
      "components/quiet-stamp/template.vue": "<b />",
      "assets/wave.svg": SVG,
      "CHANGELOG.md": "## 1.0.0\n\nNew.",
      "README.md": "# Quiet",
    });
    expect(t).toMatchObject({ id: "quiet", minFlawtrail: "0.1.0-beta.12", tokens: { colors: { primary: "#123456" }, code: { templates: { document: "<div />" }, styles: ".a { color: red; }", settings: { groups: [] } } }, components: [{ name: "quiet-stamp", label: "Stamp", template: "<b />", css: "" }], assets: [{ id: "wave", data: SVG }] });
    expect(readTheme(writeTheme(t)).theme.minFlawtrail).toBe("0.1.0-beta.12");
  });

  it("says what is wrong with it", () => {
    const files = (over: Record<string, string>) => () => themeFromFiles({ "theme.json": JSON.stringify(about), ...over });
    expect(files({ "tempaltes/document.vue": "" })).toThrow("tempaltes/document.vue isn't a file a theme has.");
    expect(files({ "theme.json": "{" })).toThrow("theme.json isn't valid JSON.");
    expect(files({ "theme.json": JSON.stringify({ ...about, licence: "MIT" }) })).toThrow(/^theme\.json/);
    expect(files({ "theme.json": JSON.stringify({ ...about, values: { code: {} } }) })).toThrow("goes in templates/");
    expect(files({ "styles.css": ".a {}" })).toThrow("there are none");
    expect(files({ "assets/wave.svg": SVG })).toThrow("isn't in the list of assets");
    expect(files({ "theme.json": JSON.stringify({ ...about, assets: [{ id: "wave", name: "Wave", file: "assets/wave.svg" }] }) })).toThrow("assets/wave.svg is missing.");
    expect(files({ "components/quiet-stamp/template.vue": "<b />" })).toThrow("needs a component.json");
  });
});

describe("the folder with all of them", () => {
  let root: string;
  const put = async (files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }
  };
  const theme = (over: object = {}) => JSON.stringify({ ...about, ...over });
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "themes-"));
    await put({ "versions.json": "{}", "quiet/theme.json": theme(), "quiet/CHANGELOG.md": "# Quiet\n\n## 1.0.0\n\nThe first version.\n" });
    await recordThemes(root, await buildThemes(root));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));
  const versions = async () => JSON.parse(await readFile(join(root, "versions.json"), "utf8")) as Record<string, Record<string, string>>;

  it("gives the same bytes for the same content, whatever wrote the lines", async () => {
    const [a] = await buildThemes(root);
    expect(a!.isNew).toBe(false);
    await put({ "quiet/theme.json": JSON.stringify(about, null, 2).replaceAll("\n", "\r\n") });
    const [b] = await buildThemes(root);
    expect(b!.text).toBe(a!.text);
    expect(b!.sha256).toBe((await versions()).quiet!["1.0.0"]);
  });

  it("refuses contents that changed under the same version, until it is raised and says what is new", async () => {
    const changed = { values: { colors: { primary: "#654321" } } };
    await put({ "quiet/theme.json": theme(changed) });
    await expect(buildThemes(root)).rejects.toThrow("themes/quiet: Its contents changed, but it is still version 1.0.0");
    await put({ "quiet/theme.json": theme({ ...changed, version: "1.1.0" }) });
    await expect(buildThemes(root)).rejects.toThrow('Say what is new under "## 1.1.0"');
    await put({ "quiet/CHANGELOG.md": "## 1.1.0\n\nWarmer.\n\n## 1.0.0\n\nThe first version.\n" });
    const [now] = await buildThemes(root);
    expect(now).toMatchObject({ isNew: true, versions: [{ version: "1.1.0", notes: expect.stringContaining("Warmer.") }, { version: "1.0.0" }] });
    const first = (await versions()).quiet!["1.0.0"];
    await recordThemes(root, [now!]);
    expect(await versions()).toEqual({ quiet: { "1.0.0": first, "1.1.0": now!.sha256 } });
    await put({ "quiet/theme.json": theme() });
    await expect(buildThemes(root)).rejects.toThrow("there is a 1.1.0 already");
  });

  it("keeps the order, and adds what is new at the end", async () => {
    await put({ "airy/theme.json": theme({ id: "airy" }), "airy/CHANGELOG.md": "## 1.0.0\n\nNew.\n" });
    const built = await buildThemes(root);
    expect(built.map((t) => [t.theme.id, t.isNew])).toEqual([["quiet", false], ["airy", true]]);
    await recordThemes(root, built);
    expect(Object.keys(await versions())).toEqual(["quiet", "airy"]);
    await rm(join(root, "quiet"), { recursive: true });
    await expect(buildThemes(root)).rejects.toThrow("People have that theme, so it can't go away.");
  });

  it("wants components that can only be the theme's own", async () => {
    await put({ "quiet/components/stamp/component.json": '{ "label": "Stamp" }', "quiet/components/stamp/template.vue": "<b />", "quiet/theme.json": theme({ version: "1.1.0" }) });
    await expect(buildThemes(root)).rejects.toThrow("has to be called quiet-stamp");
  });
});

it("the themes that come with Flawtrail are as recorded, and none was changed without a new version", async () => {
  const known = JSON.parse(await readFile(join(OURS, "versions.json"), "utf8")) as Record<string, Record<string, string>>;
  const built = await buildThemes(OURS);
  expect(built.map((t) => t.theme.id)).toEqual(Object.keys(known));
  for (const t of built) {
    expect([t.theme.id, t.theme.license, t.theme.publisher]).toEqual([t.theme.id, "MIT", "Flawtrail"]);
    expect(readTheme(t.text).hash).toBe(t.sha256);
  }
  // A copy elsewhere, as in an image, makes the same files.
  const copy = await mkdtemp(join(tmpdir(), "themes-copy-"));
  await cp(OURS, copy, { recursive: true });
  expect((await buildThemes(copy)).map((t) => t.sha256)).toEqual(built.map((t) => t.sha256));
  await rm(copy, { recursive: true, force: true });
}, 60_000);

describe("a theme that needs a newer Flawtrail", () => {
  const text = writeTheme({ ...themeFromFiles({ "theme.json": JSON.stringify({ ...about, minFlawtrail: "0.2.0" }) }) });

  it("says so, before anything else in the file is read", () => {
    expect(readTheme(text).theme.minFlawtrail).toBe("0.2.0");
    expect(readTheme(text, "0.2.0").theme.id).toBe("quiet");
    expect(() => readTheme(text, "0.1.0-beta.12")).toThrow("Needs Flawtrail 0.2.0 or newer.");
    // One that is written in a way this Flawtrail doesn't know yet.
    const later = JSON.stringify({ ...JSON.parse(text), somethingNew: true });
    expect(() => readTheme(later, "0.1.0-beta.12")).toThrow("Needs Flawtrail 0.2.0 or newer.");
  });

  it("is on the list with the same word as in its file", () => {
    const c = emptyCatalog("Test list");
    listFile(c, text, { file: "quiet.json", trust: "reviewed", notes: "" });
    expect(c.themes[0]!.versions[0]!.minFlawtrail).toBe("0.2.0");
    const list = parseCatalog(JSON.stringify({ ...c, sequence: 1 }));
    const about = (l: typeof list) => catalogProblems(l, new Map([["quiet.json", text]])).filter((p) => p.includes("which Flawtrail it needs"));
    expect(about(list)).toEqual([]);
    delete list.themes[0]!.versions[0]!.minFlawtrail;
    expect(about(list)).toHaveLength(1);
  });
});
