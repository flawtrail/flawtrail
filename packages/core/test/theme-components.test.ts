import { describe, expect, it } from "vitest";
import { BUILTIN_CATALOGUE, BUILTIN_COMPONENT_NAMES, build, componentNames, customComponentInputSchema, linesBeforeCss, missingComponents, safeParseThemeTokens, themeCodeFiles, themeCodeSchema, themeComponentFile, themeComponents, themeFilePath, themePlace, themeValueLabel, type ThemeCode } from "../src";

// What a theme holds besides its templates: components, and templates for Word.

const code = (components: object, templates: Record<string, string> = {}) => ({ templates, components });
const parse = (components: object, templates?: Record<string, string>) => themeCodeSchema.parse(code(components, templates));
const wrong = (components: object, templates?: Record<string, string>) => (themeCodeSchema.safeParse(code(components, templates)).error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);

describe("the components of a theme", () => {
  it("are what the report calls them, with the words and properties of a built-in one that it changes", () => {
    const [own, over] = themeComponents(parse({ "severity-summary": { template: "<i />", docx: "<b />" }, "risk-dashboard": { template: "<u />", css: ".a {}", inline: true, args: [{ key: "title", label: "Title", kind: "text" }] } }));
    expect(own).toEqual({ name: "risk-dashboard", tag: "theme-risk-dashboard", label: "Risk dashboard", description: "", icon: "puzzle", inline: true, args: [{ key: "title", label: "Title", kind: "text" }], overrides: false, template: "<u />", css: ".a {}" });
    const builtin = BUILTIN_CATALOGUE.find((c) => c.name === "severity-summary")!;
    expect(over).toEqual({ name: "severity-summary", tag: "severity-summary", label: builtin.label, description: builtin.description, icon: builtin.icon, inline: false, args: builtin.args, overrides: true, template: "<i />", css: "", docxTemplate: "<b />" });
    expect(themeComponents(null)).toEqual([]);
    expect(themeComponents(themeCodeSchema.parse({ templates: {} }))).toEqual([]);
  });

  it("leave an older theme as it was", () => {
    expect(themeCodeSchema.parse({ templates: { document: "" } })).not.toHaveProperty("components");
  });

  it("say what can't be", () => {
    expect(wrong({ "severity-summary": { template: "", label: "Mine" } })).toEqual(["components.severity-summary.label: severity-summary is a built-in component: only what it looks like can be changed"]);
    expect(wrong({ finding: { template: "" } })).toEqual(["components.finding: A finding is drawn by the template finding (templates/finding.vue)"]);
    expect(wrong({ "finding-details": { template: "" } })[0]).toContain("templates/finding.vue");
    expect(wrong({ "attack-paths": { template: "" } })[0]).toContain("the component attack-path");
    expect(wrong({ "theme-box": { template: "" } })[0]).toContain('Leave out "theme-"');
    expect(wrong({ box: { template: "" } }, { box: "" })).toEqual(["components.box: There is a template called box too. Give one of them another name"]);
    expect(wrong({ chart: { template: "" } }, { chart: "", "cover.docx": "" })).toEqual([]);
    expect(wrong({ Box: { template: "" } })[0]).toMatch(/^components\.Box/);
    expect(wrong({ constructor: { template: "" } })).toEqual([]);
    expect(wrong({ box: { template: "", colour: "red" } })[0]).toContain("colour");
    expect(wrong({}, { "cover.pdf": "" })[0]).toMatch(/^templates\.cover\.pdf/);
    expect(wrong(Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`box-${i}`, { template: "" }])))).toEqual(["components: A theme can have at most 40 components"]);
    expect(wrong({ box: { template: "x".repeat(64 * 1024 + 1) } })[0]).toMatch(/^components\.box\.template/);
  });

  it("keep their names to themselves: the library can't take one", () => {
    const own = { label: "Box", template: "" };
    expect(customComponentInputSchema.safeParse({ ...own, name: "theme-box" }).error?.issues[0]?.message).toContain("belong to the components of report themes");
    expect(customComponentInputSchema.safeParse({ ...own, name: "themed-box" }).success).toBe(true);
  });

  it("are missing from a report that isn't in their theme", () => {
    const { doc, p, cmp, icmp } = build;
    const theme = parse({ box: { template: "" }, metric: { template: "" } }) as ThemeCode;
    const names = componentNames(theme, [{ name: "stamp" }]);
    expect(names).toEqual([...BUILTIN_CATALOGUE.map((c) => c.name), "stamp", "theme-box"]);
    const text = doc(cmp("theme-gone", {}), cmp("theme-box", {}), p("Text ", icmp("stamp", {}), icmp("other", {})), cmp("metric", {}), cmp("theme-gone", {}));
    expect(missingComponents(text, names)).toEqual(["theme-gone", "other"]);
    expect(missingComponents(text, componentNames(null, []))).toEqual(["theme-gone", "theme-box", "stamp", "other"]);
    expect(missingComponents(null, [])).toEqual([]);
  });

  it("every built-in component is in the catalogue once", () => {
    expect(BUILTIN_CATALOGUE.map((c) => c.name).sort()).toEqual([...BUILTIN_COMPONENT_NAMES].sort());
  });
});

describe("where it is in the folder", () => {
  it("names the file and the place in it", () => {
    expect(["footer", "cover.docx", "styles.css", "settings.json", "components/box.vue"].map(themeFilePath)).toEqual(["templates/footer.vue", "templates/cover.docx.vue", "styles.css", "settings.json", "components/box.vue"]);
    const place = (tokens: object) => themePlace(safeParseThemeTokens(tokens).error!.issues[0]!.path);
    expect(place({ code: code({ box: { template: "", args: [{ key: "a", label: "A", kind: "colour" }] } }) })).toEqual({ file: "components/box.json", path: ["properties", 0, "kind"] });
    expect(place({ code: code({ box: { template: 1 } }) }).file).toBe("components/box.vue");
    expect(place({ code: code({ box: { template: "", docx: 1 } }) }).file).toBe("components/box.docx.vue");
    expect(place({ code: code({}, { "cover.docx": 1 as never }) }).file).toBe("templates/cover.docx.vue");
    expect(place({ code: { templates: {}, settings: { groups: [{ builtin: "nothing" }] } } })).toEqual({ file: "settings.json", path: ["groups", 0, "builtin"] });
    expect(place({ colors: { primary: "red" } })).toEqual({ file: "theme.json", path: ["values", "colors", "primary"] });
  });

  it("shows the code as those files, with the lines of the CSS where they are", () => {
    const c = parse({ box: { template: "<p>\n</p>", css: ".a {}", docx: "<b />", label: "Box", args: [] } }) as ThemeCode;
    const files = themeCodeFiles(c);
    expect(files["components/box.vue"]).toBe("<p>\n</p>\n<style>\n.a {}\n</style>\n");
    expect(files["components/box.vue"]!.split("\n")[linesBeforeCss("<p>\n</p>")]).toBe(".a {}");
    expect(files["components/box.docx.vue"]).toBe("<b />");
    expect(JSON.parse(files["components/box.json"]!)).toEqual({ label: "Box", properties: [] });
    expect(themeComponentFile({ template: "<b />", css: "" })).toBe("<b />");
    expect(themeValueLabel("code.components.box.css", c)).toBe("components/box.vue");
  });
});
