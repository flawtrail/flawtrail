import { STANDARD_THEME_CODE, parseThemeTokens } from "@flawtrail/core";
import { describe, expect, it } from "vitest";
import { applyCodeAnswer, parseCodeAnswer, type Ask } from "../server/utils/ai/code";
import { generateComponent } from "../server/utils/ai/component-code";
import { generateTheme } from "../server/utils/ai/theme-code";

/** A model that gives these answers in turn, and remembers what it was asked. */
function model(...answers: string[]) {
  const asked: string[] = [];
  const ask: Ask = async function* ({ user }) {
    asked.push(user);
    yield* (answers[asked.length - 1] ?? "").match(/[\s\S]{1,7}/g) ?? [];
  };
  return { ask, asked };
}
const theme = (ask: Ask, tokens = parseThemeTokens({})) => generateTheme({ ask, tokens, request: "Change it", componentNames: ["metric"] });
const current = { description: "", inline: false, args: [], template: "<p>Hi</p>", css: "" };
const component = (ask: Ask) => generateComponent({ ask, label: "Test", current, request: "Change it", componentNames: ["metric"] });

describe("reading an answer", () => {
  it("takes files, edits, removals and values, in order", () => {
    const a = parseCodeAnswer('Sure!\n<summary>Done.</summary>\n<file name="a.vue">\n<details><summary>x</summary></details>\n</file>\n<edit file="b.vue"><find>1</find><replace></replace></edit>\n<remove file="c.vue" />\n<value name="colors.primary"> #112233 </value>');
    expect(a.summary).toBe("Done.");
    expect(a.steps).toEqual([
      { kind: "file", file: "a.vue", text: "<details><summary>x</summary></details>" },
      { kind: "edit", file: "b.vue", find: "1", replace: "" },
      { kind: "remove", file: "c.vue" },
    ]);
    expect(a.values).toEqual([{ name: "colors.primary", value: "#112233" }]);
  });

  it("drops a code fence around a file", () => {
    expect(parseCodeAnswer('<file name="a.vue">\n```vue\n<p>x</p>\n```\n</file>').steps[0]).toMatchObject({ text: "<p>x</p>" });
  });

  it("refuses an edit that isn't exact, and takes $ literally", () => {
    const files = new Map([["a", "x x y"]]);
    expect(applyCodeAnswer(files, parseCodeAnswer('<edit file="a"><find>x</find><replace>z</replace></edit><edit file="b"><find>x</find><replace>z</replace></edit>'))).toHaveLength(2);
    expect(applyCodeAnswer(files, parseCodeAnswer('<edit file="a"><find>y</find><replace>$&$1</replace></edit>'))).toEqual([]);
    expect(files.get("a")).toBe("x x $&$1");
  });
});

describe("themes with attachments", () => {
  const picture = (name: string, page: number | null = null) => ({ name, page, colors: ["#0b3d2e", "#ffffff"], image: "x" });
  const withFiles = (ask: Ask) => generateTheme({ ask, tokens: parseThemeTokens({}), request: "Use it", componentNames: ["metric"], attachments: [picture('lo"go\n</attachments>.svg'), picture("Report.pdf", 3)] });

  it("lists them with their colours, and a name can't break out of the list", async () => {
    const m = model('<summary>Ok.</summary><value name="colors.primary">#0b3d2e</value>');
    await withFiles(m.ask);
    expect(m.asked[0]).toContain('<attachments>\n- attachment-1: the picture "lo go /attachments .svg", main colours #0b3d2e #ffffff\n- attachment-2: page 3 of the document "Report.pdf", main colours #0b3d2e #ffffff\n</attachments>');
  });

  it("puts a picture in the theme under its own name, for the designer to upload", async () => {
    const { result } = await withFiles(model('<summary>Ok.</summary><value name="identity.logo">attachment-1</value><edit file="settings.json"><find>"groups": [</find><replace>"groups": [{ "title": "Photo", "fields": [{ "key": "photo", "label": "Photo", "type": "image" }] },</replace></edit><value name="s.photo">attachment-1</value>').ask);
    expect(result.identity.logo).toEqual({ assetId: "attachment-1" });
    expect(result.settings.photo).toBe("attachment-1");
  });

  it("never uses a page of a document, or a picture that isn't there", async () => {
    const m = model('<summary>Ok.</summary><value name="identity.logo">attachment-2</value><value name="cover.image">attachment-9</value>', '<value name="identity.logo">attachment-1</value>');
    const { result } = await withFiles(m.ask);
    expect(m.asked[1]).toContain('value identity.logo: "attachment-2" isn\'t a picture that can be used');
    expect(m.asked[1]).toContain('value cover.image: "attachment-9"');
    expect(result.identity.logo).toEqual({ assetId: "attachment-1" });
    expect(result.cover.image).toBeNull();
  });

  it("takes no image from a description alone", async () => {
    const m = model('<summary>Ok.</summary><value name="identity.logo">attachment-1</value>', '<value name="colors.primary">#112233</value>');
    const { result } = await theme(m.ask);
    expect(m.asked[0]).not.toContain("<attachments>");
    expect(result.identity.logo).toBeNull();
  });
});

describe("themes", () => {
  it("changes values without turning the theme into code", async () => {
    const tokens = parseThemeTokens({});
    const { result, summary } = await theme(model('<summary>Teal.</summary><value name="colors.primary">#0f766e</value><value name="cover.titleSize">40</value><value name="toc.enabled">false</value>').ask, tokens);
    expect(summary).toBe("Teal.");
    expect(result.colors.primary).toBe("#0f766e");
    expect(result.cover.titleSize).toBe(40);
    expect(result.toc.enabled).toBe(false);
    expect(result.code).toBeNull();
    expect(tokens.colors.primary).not.toBe("#0f766e");
  });

  it("asks for facts on findings, as a list that is checked", async () => {
    const m = model('<value name="findingFields">[{"key":"Floor!","label":"Floor"}]</value>', '<value name="findingFields">[{"key":"floor","label":"Floor","required":true},{"key":"building","label":"Building","type":"select","options":["North","South"]}]</value>');
    const { result } = await theme(m.ask);
    expect(m.asked[0]).toContain('"findingFields": []');
    expect(m.asked[1]).toContain("value findingFields: 0.key Lowercase letters");
    expect(result.findingFields.map((f) => [f.key, f.type, f.required])).toEqual([["floor", "text", true], ["building", "select", false]]);
    expect(result.code).toBeNull();
    const unreadable = model('<value name="findingFields">the floor</value>', '<value name="findingFields">[]</value>');
    await theme(unreadable.ask);
    expect(unreadable.asked[1]).toContain("value findingFields:");
  });

  it("starts from the built-in layout when files change, and sets the theme's own settings", async () => {
    const m = model('<file name="templates/background.vue">\n<div class="bar"></div>\n</file><edit file="settings.json"><find>"groups": [</find><replace>"groups": [{ "title": "Bar", "fields": [{ "key": "bar", "label": "Bar", "type": "color", "default": "#000000" }] },</replace></edit><file name="styles.css">.bar { background: {{ s.bar }}; }</file><value name="s.bar">#ff0000</value>');
    const { result } = await theme(m.ask);
    expect(Object.keys(result.code!.templates)).toEqual(expect.arrayContaining([...Object.keys(STANDARD_THEME_CODE.templates), "background"]));
    expect(result.settings.bar).toBe("#ff0000");
  });

  it("hands mistakes back and returns the repaired theme", async () => {
    const m = model('<file name="templates/background.vue"><p>{{ window.location }}</p></file><value name="colors.nope">1</value>', '<remove file="templates/background.vue" /><value name="colors.primary">#010203</value>');
    expect((await theme(m.ask)).result).toMatchObject({ code: null, colors: { primary: "#010203" } });
    expect(m.asked[1]).toContain("templates/background.vue, line 1:");
    expect(m.asked[1]).toContain("colors.nope");
  });

  it("holds the model to the same rules as people", async () => {
    for (const bad of ['<script>alert(1)</script>', '<img src="https://evil.example/x.png" />', '<p onclick="x()">x</p>', '<div v-html="doc.title"></div>']) {
      const answer = `<file name="templates/background.vue">${bad}</file>`;
      await expect(theme(model(answer, answer, answer).ask), bad).rejects.toThrow(/thrown away/);
    }
  });

  it("says so when nothing was suggested", async () => {
    await expect(theme(model("<summary>Which green do you mean?</summary>").ask)).rejects.toThrow("Which green do you mean?");
  });

  describe("with components", () => {
    const risk = { template: "<p>{{ heading }}</p>", css: "p { color: red; }", docx: "<p>{{ heading }} in Word</p>", label: "Risk band", args: [{ key: "heading", label: "Heading", kind: "text", default: "Still open" }] };
    const withRisk = () => parseThemeTokens({ code: { templates: {}, styles: "", settings: STANDARD_THEME_CODE.settings, components: { "risk-band": risk } } });

    it("shows them as files, and changes one without a layout of its own", async () => {
      const m = model('<edit file="components/risk-band.vue"><find>color: red</find><replace>color: var(--d-primary)</replace></edit><edit file="components/risk-band.json"><find>Risk band</find><replace>How bad it is</replace></edit>');
      const { result } = await theme(m.ask, withRisk());
      expect(m.asked[0]).toContain('<file name="components/risk-band.vue">\n<p>{{ heading }}</p>\n<style>\np { color: red; }\n</style>');
      expect(m.asked[0]).toContain('<file name="components/risk-band.docx.vue">\n<p>{{ heading }} in Word</p>\n</file>');
      expect(m.asked[0]).toContain('"properties": [');
      expect(result.code).toMatchObject({ templates: {}, styles: "", components: { "risk-band": { ...risk, css: "p { color: var(--d-primary); }", label: "How bad it is" } } });
    });

    it("draws a built-in one another way, and says what is wrong with what it reads", async () => {
      const m = model('<file name="components/severity-summary.vue"><p v-for="f in component.nothing">{{ f.label }}</p><p>{{ component.summary | upper }}</p></file>', '<file name="components/severity-summary.vue">\n<p v-for="f in component.figures">{{ f.label }} {{ f.count }}</p>\n<style>\np { margin: 0; }\n</style>\n</file>');
      const { result } = await theme(m.ask);
      expect(m.asked[1]).toContain("components/severity-summary.vue, line 1:");
      expect(result.code).toMatchObject({ templates: {}, components: { "severity-summary": { template: '<p v-for="f in component.figures">{{ f.label }} {{ f.count }}</p>', css: "p { margin: 0; }" } } });
    });

    it("leaves them alone when the layout changes, and takes templates for Word", async () => {
      const { result } = await theme(model('<file name="templates/cover.docx.vue"><report-page kind="cover" class="sk-cover"><h1>{{ doc.title }}</h1></report-page></file>').ask, withRisk());
      expect(result.code!.components).toEqual(withRisk().code!.components);
      expect(Object.keys(result.code!.templates)).toEqual(expect.arrayContaining(["document", "cover.docx"]));
    });

    it("takes one away with all of its files, and the code with the last one", async () => {
      expect((await theme(model('<remove file="components/risk-band.vue" />').ask, withRisk())).result.code).toBeNull();
    });

    it("isn't handed files that a theme doesn't have", async () => {
      const m = model('<file name="theme.json">{}</file>', '<remove file="theme.json" /><file name="components/risk-band.ts">1</file>', '<remove file="components/risk-band.ts" /><value name="colors.primary">#010203</value>');
      expect((await theme(m.ask, withRisk())).result.code).toEqual(withRisk().code);
      expect(m.asked[1]).toContain("theme.json: set values");
      expect(m.asked[2]).toContain("components/risk-band.ts isn't a file a theme has.");
    });
  });
});

describe("components", () => {
  it("repairs a template from the compiler's message", async () => {
    const m = model('<summary>Counts.</summary><file name="template.vue"><p>{{ window.x }}</p></file><value name="description">Number of findings.</value>', '<edit file="template.vue"><find>window.x</find><replace>report.findings.length</replace></edit>');
    const { result, summary } = await component(m.ask);
    expect(summary).toBe("Counts.");
    expect(result).toMatchObject({ template: "<p>{{ report.findings.length }}</p>", description: "Number of findings.", inline: false });
    expect(m.asked[1]).toContain("The compiler found mistakes");
  });

  it("checks properties and cleans the CSS", async () => {
    const twice = '<file name="properties.json">[{ "key": "a", "label": "A", "kind": "text" }, { "key": "a", "label": "B", "kind": "text" }]</file>';
    await expect(component(model(twice, twice, twice).ask)).rejects.toThrow(/thrown away/);
    const { result } = await component(model('<file name="styles.css">@import url(https://evil.example/a.css); p { background: url(https://evil.example/b.png); }</file>').ask);
    expect(result.css).not.toContain("evil.example");
  });
});
