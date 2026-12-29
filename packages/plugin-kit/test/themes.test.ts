import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { catalogProblems, parseCatalog } from "../src/catalog.ts";
import { emptyCatalog, listFile } from "../src/listing.ts";
import { ThemeFileError, themeFromFiles, themeToFiles } from "../src/theme-files.ts";
import { buildThemes, recordThemes } from "../src/theme-folder.ts";
import { readTheme, themeNeeds, writeTheme } from "../src/theme.ts";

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
    expect(files({ "assets/wave.svg": SVG })).toThrow("isn't in the list of assets");
    expect(files({ "theme.json": JSON.stringify({ ...about, assets: [{ id: "wave", name: "Wave", file: "assets/wave.svg" }] }) })).toThrow("assets/wave.svg is missing.");
    expect(files({ "components/quiet-stamp/template.vue": "<b />" })).toThrow("needs a component.json");
    expect(files({ "components/Stamp.vue": "" })).toThrow("Names are in small letters.");
    expect(files({ "components/stamp.pdf.vue": "" })).toThrow("isn't a file a theme has");
    expect(files({ "components/stamp.json": '{ "args": [] }' })).toThrow('goes in "properties"');
    expect(files({ "components/stamp.json": '{ "css": "" }' })).toThrow("components/stamp.vue");
    expect(files({ "components/stamp.json": "[]" })).toThrow("has to be an object");
    expect(() => themeFromFiles({})).toThrow("theme.json is missing.");
  });

  it("says where, for tools that show it", () => {
    const fails = (over: Record<string, string>): ThemeFileError => {
      try {
        themeFromFiles({ "theme.json": JSON.stringify(about), ...over });
      } catch (e) {
        return e as ThemeFileError;
      }
      throw new Error("It took it.");
    };
    expect(fails({ "settings.json": '{\n  "groups": [],\n}' })).toMatchObject({ name: "ThemeFileError", file: "settings.json", line: 3, message: "settings.json isn't valid JSON. Look at line 3." });
    expect(fails({ "theme.json": JSON.stringify({ ...about, assets: [{ id: "a" }] }) })).toMatchObject({ file: "theme.json", path: ["assets", 0, "name"] });
    expect(fails({ "templates/Cover.vue": "" }).file).toBe("templates/Cover.vue");
  });

  describe("with components of its own", () => {
    const from = (over: Record<string, string>) => (themeFromFiles({ "theme.json": JSON.stringify(about), ...over }).tokens.code ?? null) as { templates: Record<string, string>; components?: Record<string, object> } | null;

    it("reads a component, its CSS, its version for Word and what it is called", () => {
      expect(
        from({
          "templates/cover.vue": "<p />",
          "templates/cover.docx.vue": "<b />",
          "components/severity-summary.vue": "<i />\r\n\r\n<style>\r\n.a { color: red; }\r\n</style>\r\n",
          "components/dashboard.vue": "<u />\n",
          "components/dashboard.docx.vue": "<s />",
          "components/dashboard.json": '{ "$schema": "x", "label": "Dashboard", "inline": false, "properties": [{ "key": "title" }] }',
        }),
      ).toEqual({
        format: "flawtrail-theme-code@1",
        styles: "",
        settings: { groups: [] },
        templates: { cover: "<p />", "cover.docx": "<b />" },
        components: {
          dashboard: { template: "<u />\n", css: "", docx: "<s />", label: "Dashboard", inline: false, args: [{ key: "title" }] },
          "severity-summary": { template: "<i />\n", css: ".a { color: red; }" },
        },
      });
    });

    it("takes only the last <style> as its CSS, and leaves the rest to the check", () => {
      const read = (text: string) => from({ "components/box.vue": text })!.components!.box;
      expect(read("<style>a</style><p /><style scoped>b</style>")).toEqual({ template: "<style>a</style><p />", css: "b" });
      expect(read("<p />\n<style lang=\"scss\">b</style>")).toMatchObject({ css: "" });
      expect(read("<p />\n<style>\n</style>\n")).toEqual({ template: "<p />", css: "" });
      expect(read("</style>")).toEqual({ template: "</style>", css: "" });
    });

    it("doesn't stop at one that doesn't work yet", () => {
      expect(from({ "components/box.json": '{ "label": 5 }' })!.components).toEqual({ box: { template: "", css: "", label: 5 } });
      expect(from({ "components/constructor.vue": "<b />" })!.components).toEqual({ constructor: { template: "<b />", css: "" } });
      expect(from({ "styles.css": ".a {}" })).toMatchObject({ styles: ".a {}", templates: {} });
      expect(from({ "templates/a.vue": "<div", ".DS_Store": "x", ".git/config": "x", "assets/Thumbs.db": "x" })!.templates).toEqual({ a: "<div" });
    });

    it("reads a long file of nothing but tags quickly", () => {
      const start = performance.now();
      from({ "components/box.vue": "<style>".repeat(200_000) + "x</style>", "components/box2.vue": "</style>".repeat(200_000) });
      themeNeeds({ code: { templates: { a: "{{".repeat(200_000), b: "<report-body ".repeat(20_000) + "<chart ".repeat(20_000), c: `{{ ${"section ".repeat(20_000)} }}` } } });
      expect(performance.now() - start).toBeLessThan(1500);
    });
  });

  it("goes back to the same files", async () => {
    const t = themeFromFiles({
      "theme.json": JSON.stringify({ ...about, source: "https://example.com/quiet", assets: [{ id: "wave", name: "Wave", file: "assets/some.svg" }] }),
      "templates/cover.vue": "<p />\n",
      "templates/cover.docx.vue": "",
      "styles.css": ".a {}\n",
      "settings.json": '{ "groups": [{ "builtin": "colors" }] }',
      "components/box.vue": "<p>\n</p>\n\n<style>\n\n.a {}\n\n</style>\n",
      "components/box.docx.vue": "<b />",
      "components/box.json": '{ "label": "Box", "properties": [] }',
      "components/chart.vue": "<p />",
      "components/quiet-stamp/component.json": '{ "label": "Stamp" }',
      "components/quiet-stamp/template.vue": "<b />",
      "assets/some.svg": SVG,
    });
    const files = themeToFiles(t);
    expect(Object.keys(files).sort()).toEqual([
      "assets/wave.svg", "components/box.docx.vue", "components/box.json", "components/box.vue", "components/chart.vue", "components/quiet-stamp/component.json", "components/quiet-stamp/template.vue",
      "settings.json", "styles.css", "templates/cover.docx.vue", "templates/cover.vue", "theme.json",
    ]);
    expect(files["components/box.vue"]).toBe("<p>\n</p>\n\n<style>\n\n.a {}\n\n</style>\n");
    expect(themeFromFiles(files)).toEqual(t);
    expect(Object.keys(themeToFiles(themeFromFiles({ "theme.json": JSON.stringify(about) })))).toEqual(["theme.json"]);
    for (const { theme } of await buildThemes(OURS)) {
      const { format: _, ...about } = theme;
      expect(themeFromFiles(themeToFiles(about))).toEqual(about);
    }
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

  it("says it by itself when it has something that is new", () => {
    const needs = (files: Record<string, string>, more: object = {}) => readTheme(writeTheme(themeFromFiles({ "theme.json": JSON.stringify({ ...about, ...more }), ...files }))).theme.minFlawtrail;
    const since = "0.1.0-beta.19";
    expect(needs({ "components/chart.vue": "<b />" })).toBe(since);
    expect(needs({ "templates/cover.docx.vue": "<b />" })).toBe(since);
    expect(needs({ "components/chart.vue": "<b />" }, { minFlawtrail: "0.1.0-beta.12" })).toBe(since);
    expect(needs({ "components/chart.vue": "<b />" }, { minFlawtrail: "0.2.0" })).toBe("0.2.0");
    for (const t of ['<path :d="arc(1, 1, 1, 0, 1, 0)" />', "{{ sin(0) }}", `<b v-if="output.format === 'docx'" />`, '<report-body role="scope" />', '<chart type="gauge" />', "{{ builtin('chart').total }}", "{{ sections.find((x) => x.role === 'scope').title }}"]) expect(needs({ "templates/a.vue": t }), t).toBe(since);
    expect(needs({ "templates/a.vue": '<b style="width: clamp(1mm, 2mm, 3mm)">The point (or arc) {{ person.role }}</b>', "styles.css": ".a { width: clamp(1mm, 2mm, 3mm); }" })).toBeUndefined();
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
