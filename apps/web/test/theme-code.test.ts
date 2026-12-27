import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STANDARD_THEME_CODE, THEME_CODE_FORMAT, type ThemeCode } from "@flawtrail/core";
import { buildThemes } from "@flawtrail/plugin-kit/theme-folder";
import { addStandardTemplate, parseSettingsText, placeOf, renameTemplate, settingsText, templateOrder, themeNav } from "../app/utils/theme-code";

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
  });
});
