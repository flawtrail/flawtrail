import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME_TOKENS, STANDARD_THEME_CODE, THEME_CODE_FORMAT, type ThemeCode } from "@flawtrail/core";
import { buildThemes } from "@flawtrail/plugin-kit/theme-folder";
import {
  aboutText, addStandardTemplate, changedFiles, hasLayout, jsonErrors, parseSettingsText, placeOf, printedIn, readAbout, readThemeFile, removeComponent, renameComponent, renameTemplate, setComponent, settingsText, standsFor, templateOrder, themeFiles, themeNav,
  withoutLayout, writeThemeFile,
} from "../app/utils/theme-code";

import { templateSuggestions } from "../app/utils/theme-completions";

const OURS = (await buildThemes(join(import.meta.dirname, "../../../themes"))).flatMap(({ theme }) => (theme.tokens.code ? [{ id: theme.id, code: theme.tokens.code as ThemeCode }] : []));
const ASSURANCE = OURS.find((t) => t.id === "assurance")!.code;
const SECTIONS = [
  { key: "brand" as const, label: "Brand", icon: "stamp" },
  { key: "severity" as const, label: "Severity", icon: "shield-alert" },
];
const empty = (): ThemeCode => ({ format: THEME_CODE_FORMAT, templates: {}, styles: "", settings: { groups: [] } });

describe("the settings menu of a theme written as code", () => {
  it("lists what the theme declares, with groups of one section together", () => {
    expect(themeNav(null, SECTIONS).map((e) => e.label)).toEqual(["Brand", "Severity"]);
    const nav = themeNav(ASSURANCE, SECTIONS);
    expect(nav.map((e) => e.label)).toEqual(["Brand", "Cover", "Pages", "Contact page", "Severity"]);
    expect(nav[0]).toMatchObject({ icon: "stamp", groups: [{ title: "Identity" }, { title: "Colours" }] });
    expect(nav[4]).toMatchObject({ key: "severity", builtin: "severity" });
  });

  it("always has the fields on findings, which aren't a matter of layout", () => {
    const sections = [...SECTIONS, { key: "findings" as const, label: "Fields on findings", icon: "list-plus" }];
    expect(themeNav(ASSURANCE, sections).at(-1)).toMatchObject({ key: "findings", builtin: "findings" });
    const code = { ...empty(), settings: { groups: [{ builtin: "findings" as const }, { builtin: "brand" as const }] } };
    const nav = themeNav(code, sections);
    expect(nav.map((e) => e.key)).toEqual(["findings", "brand"]);
    expect(placeOf(["findingFields", 0, "label"], nav)).toEqual({ section: "findings" });
  });

  it("knows the icons that our own themes ask for", () => {
    // One it doesn't have becomes a puzzle piece, without a word.
    const icons = readFileSync(new URL("../../../packages/ui/src/icons.ts", import.meta.url), "utf8");
    for (const { id, code } of OURS) {
      for (const g of code.settings.groups) if ("icon" in g && g.icon) expect(icons, `${g.icon} in ${id}`).toContain(`"${g.icon}":`);
    }
  });
});

describe("theme files", () => {
  it("adds a page template with the partials it needs, and leaves the rest alone", () => {
    const code = empty();
    code.templates.cover = "<p>Mine</p>";
    addStandardTemplate(code, "document");
    expect(templateOrder(code)).toEqual(["document", "contents", "cover"]);
    expect(code.templates.cover).toBe("<p>Mine</p>");
    addStandardTemplate(code, "finding");
    expect(code.templates.evidence).toBe(STANDARD_THEME_CODE.templates.evidence);
  });

  it("renames a partial in every tag that prints it", () => {
    const code = empty();
    code.templates = { document: '<theme-box :x="1" /><theme-box-two /><theme-box></theme-box>', box: "a", "box-two": "b" };
    renameTemplate(code, "box", "panel");
    expect(code.templates).toEqual({ document: '<theme-panel :x="1" /><theme-box-two /><theme-panel></theme-panel>', panel: "a", "box-two": "b" });
  });
});

describe("the files of a theme with components", () => {
  const RISK = { template: "<h4>{{ title }}</h4>", css: "h4 { margin: 0; }", label: "Risk band", args: [{ key: "title", label: "Title", kind: "text" as const }] };
  const full = (): ThemeCode => ({
    ...empty(),
    templates: { document: "<theme-risk-band />", cover: "a", "cover.docx": "b", "document.docx": "<theme-risk-band></theme-risk-band><theme-risk-band-two />" },
    components: { "risk-band": { ...RISK, docx: "<p>{{ title }}</p>" }, "severity-summary": { template: "<theme-risk-band />", css: "" } },
  });

  it("are those of its folder, with the ones for Word under what they stand in for", () => {
    expect(themeFiles(full())).toEqual([
      "document", "document.docx", "cover", "cover.docx",
      "components/risk-band.vue", "components/risk-band.docx.vue", "components/risk-band.json", "components/severity-summary.vue",
      "styles.css", "settings.json",
    ]);
  });

  it("say what is in the theme, and take over what is typed into them", () => {
    const code = full();
    for (const file of themeFiles(code)) {
      const text = readThemeFile(code, file);
      expect(writeThemeFile(code, file, text), file).toBe(true);
      expect(code, file).toEqual(full());
      expect(standsFor(code, file, text), file).toBe(true);
    }
    writeThemeFile(code, "components/risk-band.vue", "<h5>New</h5>\n<style scoped>\nh5 { color: red; }\n</style>");
    expect(code.components!["risk-band"]).toMatchObject({ template: "<h5>New</h5>", css: "h5 { color: red; }", label: "Risk band" });
    writeThemeFile(code, "components/risk-band.json", '{ "label": "Band", "inline": true }');
    expect(code.components!["risk-band"]).toEqual({ template: "<h5>New</h5>", css: "h5 { color: red; }", docx: "<p>{{ title }}</p>", label: "Band", inline: true });
  });

  it("keep a text as it was typed for as long as it says the same", () => {
    const code = full();
    const typed = '{"label":"Risk band","properties":[{"kind":"text","key":"title","label":"Title"}]}';
    expect(standsFor(code, "components/risk-band.json", typed)).toBe(true);
    code.components!["risk-band"]!.label = "Other";
    expect(standsFor(code, "components/risk-band.json", typed)).toBe(false);
    // Nothing else has what somebody is in the middle of typing.
    expect(standsFor(code, "components/risk-band.json", '{ "label": ')).toBe(true);
  });

  it("put mistakes in a component's JSON on their line, and don't take them over", () => {
    const file = "components/risk-band.json";
    const errors = (text: string) => jsonErrors(file, text).map((e) => `${e.line}: ${e.message}`);
    expect(errors('{\n  "label": "A",\n  "properties": [\n    { "key": "a", "label": "A", "kind": "text" },\n    { "key": "a", "label": "B", "kind": "text" }\n  ]\n}')).toEqual(['5: key: "a" is used twice']);
    expect(errors('{\n  "args": []\n}')[0]).toMatch(/^2: args: .*properties/);
    expect(errors('{\n  "colour": "red"\n}')).toHaveLength(1);
    expect(errors("[]")).toEqual(["1: This file is an object: { … }"]);
    expect(errors('{ "$schema": "x", "label": "A" }')).toEqual([]);
    const code = full();
    expect(writeThemeFile(code, file, '{ "label": 3 }')).toBe(false);
    expect(code).toEqual(full());
  });

  it("fill the form for a component, also with what can't be taken over yet", () => {
    const twice = { label: "", args: [{ key: "a", label: "A", kind: "text" as const }, { key: "a", label: "B", kind: "text" as const }] };
    expect(jsonErrors("components/risk-band.json", aboutText(twice)).length).toBeGreaterThan(0);
    expect(readAbout(aboutText(twice))).toEqual(twice);
    expect(readAbout('{ "colour": "red" }')).toEqual({ colour: "red", args: [] });
    for (const text of ["{", "[]", "null", '{ "label": 3 }', '{ "properties": {} }', '{ "properties": [null] }', '{ "properties": [{ "key": "a", "label": "A", "kind": "x" }] }']) expect(readAbout(text), text).toBeNull();
  });

  it("follow a component that gets another name", () => {
    const code = full();
    renameComponent(code, "risk-band", "risk");
    expect(Object.keys(code.components!)).toEqual(["risk", "severity-summary"]);
    expect(code.templates.document).toBe("<theme-risk />");
    expect(code.templates["document.docx"]).toBe("<theme-risk></theme-risk><theme-risk-band-two />");
    expect(code.components!["severity-summary"]!.template).toBe("<theme-risk />");
  });

  it("rename the template for Word along with a partial", () => {
    const code = { ...empty(), templates: { box: "a", "box.docx": "b", cover: "<theme-box />" } };
    renameTemplate(code, "box", "panel");
    expect(code.templates).toEqual({ panel: "a", "panel.docx": "b", cover: "<theme-panel />" });
  });

  it("know where a component is printed", () => {
    expect(printedIn(full(), "risk-band")).toEqual(["document", "document.docx", "components/severity-summary.vue"]);
    expect(printedIn(full(), "severity-summary")).toEqual([]);
  });
});

describe("components in a theme that isn't written as code", () => {
  const band = { template: "<p>Hi</p>", css: "" };
  it("leave the layout and the settings menu as they are", () => {
    const tokens = structuredClone(DEFAULT_THEME_TOKENS);
    const menu = (["brand", "colors", "toc"] as const).map((key) => ({ key, label: key, icon: "x" }));
    const before = themeNav(tokens.code, menu);
    setComponent(tokens, "band", band);
    expect(hasLayout(tokens.code)).toBe(false);
    expect(new Set(themeNav(tokens.code, menu))).toEqual(new Set(before));
    removeComponent(tokens, "band");
    expect(tokens.code).toBeNull();
  });
  it("stay when the theme goes back to the built-in layout, with the settings they read", () => {
    const tokens = { ...structuredClone(DEFAULT_THEME_TOKENS), code: structuredClone(ASSURANCE), settings: { a: 1 } };
    expect(withoutLayout(tokens)).toMatchObject({ code: null, settings: {} });
    setComponent(tokens, "band", band);
    const back = withoutLayout(tokens);
    expect(back.code).toMatchObject({ templates: {}, styles: "", components: { band } });
    expect(back.settings).toEqual({ a: 1 });
    const keys = (code: ThemeCode) => code.settings.groups.flatMap((g) => ("fields" in g ? g.fields.flatMap((f) => ("key" in f ? [f.key] : [])) : []));
    expect(keys(back.code!)).toEqual(keys(ASSURANCE));
  });
});

describe("settings.json", () => {
  const errors = (text: string) => {
    const r = parseSettingsText(text);
    return r.ok ? [] : r.errors.map((e) => `${e.line}: ${e.message}`);
  };
  it("reads what it writes", () => {
    expect(parseSettingsText(settingsText(ASSURANCE.settings))).toEqual({ ok: true, settings: ASSURANCE.settings });
  });
  it("puts errors on the line they are about", () => {
    const at = (field: string) => `{\n  "groups": [\n    {\n      "title": "Own, \\"quoted\\"",\n      "fields": [\n        { "token": "identity.companyName" },\n        ${field}\n      ]\n    }\n  ]\n}`;
    expect(errors(at('{ "key": "a", "label": "A",\n          "type": "colour" }'))[0]).toMatch(/^8: type: /);
    expect(errors(at('{ "token": "identity.nope" }'))).toEqual(["7: token: isn't a built-in theme value"]);
    expect(errors(at('{ "key": "a", "label": "A" }'))[0]).toMatch(/^7: type: /);
    expect(errors('{\n  "groups": [\n    oops\n  ]\n}')).toEqual(["3: Not valid JSON: oops isn't a value. Text needs double quotes"]);
    expect(errors('{\n  "groups": [\n    1,\n  ]\n}')).toEqual(["4: Not valid JSON: remove the comma before this"]);
    expect(errors('{\n  "groups": [\n  ]\n')).toEqual(["4: Not valid JSON: } is missing at the end"]);
    expect(errors('{ "a" 1 }')).toEqual(['1: Not valid JSON: a colon is missing after "a"']);
    expect(errors("")).toEqual(["1: Not valid JSON: the file ends too early"]);
  });
});

describe("what the editor suggests in a template", () => {
  const code = { ...empty(), components: { "severity-summary": { template: "", css: "" }, band: { template: "", css: "", args: [{ key: "heading", label: "Heading", kind: "text" as const }] } } };
  const labels = (component?: string) => templateSuggestions(code, ["severity-summary", "metric"], component).map((s) => s.label);
  it("has what Flawtrail worked out only for the component that is replaced, each thing once", () => {
    const own = templateSuggestions(code, [], "severity-summary").filter((s) => s.label.startsWith("component."));
    expect(own.map((s) => s.label)).toEqual(expect.arrayContaining(["component.figures", "component.total", "component.values.show"]));
    expect(new Set(own.map((s) => s.label)).size).toBe(own.length);
    expect(own.find((s) => s.label === "component.figures")!.info).toMatch(/Each has severity, .*count, share/);
    expect([...labels("band"), ...labels()].filter((l) => l.startsWith("component."))).toEqual([]);
  });
  it("has the properties of a theme's own component there, and that component's tag everywhere else", () => {
    expect(labels("band")).toEqual(expect.arrayContaining(["heading", "metric"]));
    expect(labels("band")).not.toContain("theme-band");
    expect(labels("band")).not.toContain("report-page");
    expect(labels()).toEqual(expect.arrayContaining(["theme-band", "report-page", "page"]));
  });
});

describe("what a suggestion changes", () => {
  const band = { template: "<p>1</p>", css: "", label: "Risk band" };
  it("is said file by file", () => {
    const before = { ...empty(), templates: { document: "a", cover: "b" }, components: { "risk-band": band } };
    const after = { ...empty(), templates: { document: "a2", "cover.docx": "c" }, components: { "risk-band": { ...band, css: "p { margin: 0; }" }, "severity-summary": { template: "x", css: "" } } };
    expect(changedFiles(before, after)).toEqual([
      { file: "document", how: "changed" },
      { file: "cover.docx", how: "new" },
      { file: "components/risk-band.vue", how: "changed" },
      { file: "components/severity-summary.vue", how: "new" },
      { file: "cover", how: "removed" },
    ]);
    expect(changedFiles(before, structuredClone(before))).toEqual([]);
  });
  it("doesn't count the built-in layout that a first layout starts from", () => {
    const first = { ...STANDARD_THEME_CODE, templates: { ...STANDARD_THEME_CODE.templates, background: "<div />" } };
    expect(changedFiles(null, first)).toEqual([{ file: "background", how: "new" }]);
    expect(changedFiles({ ...empty(), settings: STANDARD_THEME_CODE.settings, components: { "risk-band": band } }, { ...first, components: { "risk-band": band } })).toEqual([{ file: "background", how: "new" }]);
    expect(changedFiles(null, null)).toEqual([]);
  });
});

describe("where a change was made", () => {
  const builtin = (["brand", "colors", "type", "page", "chrome", "tables"] as const).map((key) => ({ key, label: key, icon: "x" }));
  it("finds the section, by the name it goes by", () => {
    const nav = themeNav(null, builtin);
    expect(placeOf(["colors", "primary"], nav)).toEqual({ section: "colors" });
    expect(placeOf(["identity", "companyName"], nav)).toEqual({ section: "brand" });
    expect(placeOf(["footer", "left"], nav)).toEqual({ section: "chrome" });
    expect(placeOf(["watermark", "text"], nav)).toBeNull();
    expect(placeOf([], nav)).toBeNull();
  });
  it("finds a theme's own settings and its files", () => {
    const groups = [{ section: "Contact", title: "Who", fields: [{ key: "phone", label: "Phone", type: "text" as const, default: "" }] }, { title: "Look", fields: [{ token: "colors.primary" }] }, { builtin: "tables" as const }];
    const nav = themeNav({ ...empty(), settings: { groups } }, builtin);
    expect(placeOf(["settings", "phone"], nav)).toEqual({ section: "own:Contact" });
    expect(placeOf(["colors", "primary"], nav)).toEqual({ section: "own:Look" });
    expect(placeOf(["tables", "stripe"], nav)).toEqual({ section: "tables" });
    expect(placeOf(["colors", "accent"], nav)).toBeNull();
    expect(placeOf(["code", "templates", "footer"], nav)).toEqual({ file: "footer" });
    expect(placeOf(["code", "styles"], nav)).toEqual({ file: "styles.css" });
    expect(placeOf(["code", "settings", "groups", "0"], nav)).toEqual({ file: "settings.json" });
    expect(placeOf(["code"], nav)).toBeNull();
    expect(placeOf(["code", "components", "risk-band", "css"], nav)).toEqual({ file: "components/risk-band.vue" });
    expect(placeOf(["code", "components", "risk-band", "docx"], nav)).toEqual({ file: "components/risk-band.docx.vue" });
    expect(placeOf(["code", "components", "risk-band", "args", "0"], nav)).toEqual({ file: "components/risk-band.json" });
  });
});
