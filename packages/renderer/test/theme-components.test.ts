// @vitest-environment happy-dom
import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it, vi } from "vitest";
import { createSSRApp, h, type VNodeChild } from "vue";
import { renderToString } from "vue/server-renderer";
import { BUILTIN_CATALOGUE, BUILTIN_COMPONENT_NAMES, SAMPLE_META, SAMPLE_REPORT_DATA, THEME_CODE_FORMAT, build, defaultMeta, parseThemeTokens, type DocNode, type ThemeCode } from "@flawtrail/core";
import { openZip } from "@flawtrail/core/unzip";
import { ComponentHost, DocumentBody, DocumentRoot, checkThemeCode, createRenderContext, reportComponents, type RenderContextInput } from "../src/index";
import { buildComponentRegistry, compileCustomTemplate, renameThemeComponents, themeComponentForLibrary, usedComponents, type CustomComponentSource } from "../src/custom/index";
import { pageTemplates, renderThemeDocument } from "../src/theme/engine";
import { wordFile } from "../src/docx";

// Components that a theme brings along, and built-in ones that it draws in
// its own way: on the screen, in the PDF and in Word.

loadTexts();
const { doc, p, cmp } = build;

type Components = NonNullable<ThemeCode["components"]>;
const pack = (components: Record<string, Partial<Components[string]>>, more: { templates?: Record<string, string>; groups?: unknown[] } = {}) => ({
  format: THEME_CODE_FORMAT,
  templates: more.templates ?? {},
  settings: { groups: more.groups ?? [] },
  components: Object.fromEntries(Object.entries(components).map(([name, c]) => [name, { template: "", ...c }])),
});
interface More extends RenderContextInput {
  library?: CustomComponentSource[];
  without?: string[];
}
const context = (code: object | null, { library = [], without, ...more }: More = {}) => {
  const tokens = parseThemeTokens({ code });
  return createRenderContext({ tokens, meta: SAMPLE_META, report: SAMPLE_REPORT_DATA, components: reportComponents(tokens, library, { without }), ...more });
};
const ssr = async (nodes: () => VNodeChild) => (await renderToString(createSSRApp({ render: () => h("div", [nodes()]) }))).replace(/<!--[\s\S]*?-->/g, "");
const one = (name: string, code: object | null, props = {}, more: More = {}) => ssr(() => h(ComponentHost, { name, props, inline: false, ctx: context(code, more) }));
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#39;", "'").replace(/\s+/g, " ").trim();

/** The text of the Word file, a line for each paragraph. */
async function word(content: DocNode, code: object, library: CustomComponentSource[] = []) {
  const file = await wordFile({ content, meta: defaultMeta(SAMPLE_META), data: SAMPLE_REPORT_DATA, tokens: parseThemeTokens({ cover: { enabled: false }, toc: { enabled: false }, header: { enabled: false }, footer: { enabled: false }, code }), components: library, fields: [], versions: [] }, { pictures: async () => new Map() });
  for (const e of await openZip(new Blob([new Uint8Array(file)]), "report.docx")) {
    if (e.path !== "word/document.xml") continue;
    return Buffer.from(await e.read()).toString("utf8").split("</w:p>").map((x) => [...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join("")).filter(Boolean).join("\n").replaceAll("&apos;", "'");
  }
}

describe("a component that the theme brings along", () => {
  const code = pack(
    { "risk-box": { template: '<p class="box" :title="s.accent">{{ title }} {{ props.title }} {{ tokens.identity.companyName }} {{ findings.length }} {{ output.format }}</p>', css: ".box { color: red }", args: [{ key: "title", label: "Title", kind: "text", default: "Risks" }] } },
    { groups: [{ title: "Look", fields: [{ key: "accent", label: "Accent", type: "color", default: "#123456" }] }] },
  );

  it("is <theme-NAME> in reports and templates, with its properties and what the theme's templates see", async () => {
    expect(await one("theme-risk-box", code, { title: "Now" })).toContain('<div class="sk-custom sk-custom--theme-risk-box"><p title="#123456" class="box">Now Now Company 4 pdf</p></div>');
    expect(await one("theme-risk-box", code)).toContain("Risks Risks");
    const paged = { ...code, templates: { document: '<report-flow><theme-risk-box title="Here" /><theme-part /></report-flow>', part: '<theme-risk-box :title="string(findings.length)" />' } };
    expect(words(await ssr(() => renderThemeDocument(context(paged), null)))).toBe("Here Here Company 4 pdf 4 4 Company 4 pdf");
    expect(await word(doc(cmp("theme-risk-box", { title: "Now" })), code)).toBe("Now Now Company 4 docx");
  });

  it("has CSS that reaches only itself, however long its name is", async () => {
    const name = "a-very-long-name-for-a-component-as-it-is";
    const html = await ssr(() => h(DocumentRoot, { ctx: context(pack({ [name]: { template: "<b />", css: ".box { color: red }" } })) }));
    expect(html).toContain(`.sk-doc .sk-custom--theme-${name}`);
  });

  it("is on the list for reports, after the organisation's own, and can't be hidden by one of those", () => {
    const own = (name: string) => ({ name, label: name, args: [], template: "<b />" });
    const list = reportComponents(parseThemeTokens({ code }), [own("stamp"), own("theme-risk-box"), own("chart")]);
    expect(list.slice(BUILTIN_CATALOGUE.length).map((c) => [c.name, c.label, !!c.fromTheme])).toEqual([["stamp", "stamp", false], ["theme-risk-box", "Risk box", true]]);
    expect(reportComponents(parseThemeTokens({ code }), [], { without: ["theme-risk-box"] })).toHaveLength(BUILTIN_CATALOGUE.length);
    expect(reportComponents(null, [])).toHaveLength(BUILTIN_CATALOGUE.length);
  });

  it("leaves a note where a report has one that its theme doesn't have, and stops nothing", async () => {
    const html = await one("theme-gone", code, {}, { mode: "print" });
    expect(html).toContain('data-missing="theme-gone"');
    expect(words(html)).toBe("This report's theme has no component called gone");
    expect(html).not.toContain("data-theme-error");
    expect(words(await one("theme-gone", code, {}, { missing: (name) => `No ${name} here` }))).toBe("No theme-gone here");
    expect(words(await one("gone", code))).toBe("Unknown component “gone”");
    expect(await word(doc(p("Before"), cmp("theme-gone", {})), code)).toBe("Before\nThis report's theme has no component called gone");
  });

  it("prints parts of the report, with their components", async () => {
    const list = pack({ parts: { template: '<div v-for="f in findings.slice(0, 1)"><report-rich :content="f.description" /><report-code language="js" :content="props.code" /></div>', args: [{ key: "code", label: "Code", kind: "text", default: "let a" }] } });
    const report = { ...SAMPLE_REPORT_DATA, findings: SAMPLE_REPORT_DATA.findings.map((f) => ({ ...f, description: doc(p("Written down"), cmp("metric", { label: "Open", value: "3" }), cmp("theme-parts", {})) })) };
    const html = await ssr(() => h(ComponentHost, { name: "theme-parts", props: {}, inline: false, ctx: context(list, { report }) }));
    expect(html).toContain("Written down");
    expect(html).toContain("hljs-keyword");
    expect(words(html)).toContain("Open");
    // In what it prints, it is there again. That can't go on.
    expect(html.match(/can(?:'|&#39;)t contain itself/g)).toHaveLength(1);
  });
});

describe("a built-in component that the theme draws its own way", () => {
  const code = pack({ metric: { template: "<p>{{ component.values.label }}: {{ props.value }}</p>" } });

  it("is drawn so everywhere, and is the same component for everybody else", async () => {
    expect(words(await one("metric", code, { label: "Open", value: "3" }))).toBe("Open: 3");
    expect(await word(doc(cmp("metric", { label: "Open", value: "3" })), code)).toBe("Open: 3");
    const own = reportComponents(parseThemeTokens({ code }), []).find((c) => c.name === "metric")!;
    const { component: _, ...builtin } = reportComponents(null, []).find((c) => c.name === "metric")!;
    expect(own).toMatchObject(builtin);
    expect(own.custom).toBeUndefined();
  });

  it("has what the built-in one worked out, already chosen from as the report says", async () => {
    const drawn = pack({ "severity-summary": { template: `<svg viewBox="0 0 100 100"><path v-for="x in component.figures.filter(y => y.count)" :d="arc(50, 50, 40, 0, x.share, 20)" :fill="x.color" :data-count="x.count" /><text>{{ component.total }} {{ component.values.show }}</text></svg>` } });
    const all = await one("severity-summary", drawn);
    expect(all.match(/data-count="1"/g)).toHaveLength(4);
    expect(all).toContain("<text>4 all</text>");
    const report = { ...SAMPLE_REPORT_DATA, findings: SAMPLE_REPORT_DATA.findings.map((f, i) => ({ ...f, status: i ? "open" : "resolved" })) } as typeof SAMPLE_REPORT_DATA;
    expect(await one("severity-summary", drawn, { show: "open" }, { report })).toContain("<text>3 open</text>");
    expect(await one("severity-summary", drawn, { show: "nonsense" })).toContain("<text>4 all</text>");
  });

  it("can be left out, to see the built-in one", async () => {
    const plain = await one("metric", null);
    expect(await one("metric", code, {}, { without: ["metric"] })).toBe(plain);
    expect(await one("metric", code)).not.toBe(plain);
  });

  it("has the built-in one inside itself, also with something in between", async () => {
    const inside = pack({
      metric: { template: '<div class="frame"><theme-frame /></div>' },
      frame: { template: '<metric label="In here" value="7" />' },
      quote: { template: '<section><quote text="Said" /></section>' },
    });
    const html = await one("metric", inside);
    expect(html).toContain('<div class="frame">');
    expect(html).toContain("sk-c-metric");
    expect(words(html)).toContain("In here");
    expect(await one("quote", inside)).toMatch(/<section>.*<figure class="sk-c-quote".*Said/s);
    expect(await word(doc(cmp("metric", {})), inside)).toContain("In here");
    expect(await word(doc(cmp("quote", {})), inside)).toContain("Said");
    // The other way round it can't go on.
    expect(await one("theme-frame", inside)).toContain("&lt;theme-frame&gt; can&#39;t contain itself");
  });

  it("goes on over pages like the built-in one", () => {
    const flows = (code: object, name: string) => context(code).components.find((c) => c.name === name)!.flow;
    expect(flows(pack({ "findings-table": { template: "<table />" } }), "findings-table")).toBe(true);
    expect(flows(code, "metric")).toBe(false);
    expect(flows(pack({ metric: { template: '<template v-if="true"><div data-flow /></template>' } }), "metric")).toBe(true);
  });

  it("shows its mistake in its place, and stops the PDF and the Word file", async () => {
    const wrong = pack({ metric: { template: "<p>\n  {{ nope.title }}\n</p>" }, quote: { template: "<p" } });
    const html = await one("metric", wrong);
    expect(html).toContain('data-theme-error="Theme component metric, line 2: cannot read &quot;title&quot; of undefined"');
    expect(html).toContain("sk-cmp-error");
    expect(await one("quote", wrong)).toContain("Theme component quote, line 1");
    await expect(word(doc(cmp("metric", {})), wrong)).rejects.toThrow('cannot read "title" of undefined');
  });

  it("isn't drawn by a component of the organisation with the same name", () => {
    const list = buildComponentRegistry(reportComponents(null, []), [{ name: "metric", label: "Mine", args: [], template: "<b />" }], { code: parseThemeTokens({ code }).code });
    expect(list.filter((c) => c.name === "metric")).toHaveLength(1);
    expect(list.find((c) => c.name === "metric")!.label).toBe("Metric");
  });
});

describe("what stands in for a template in Word", () => {
  it("is used there, and only there", async () => {
    const code = pack(
      { box: { template: "<p>On the page</p>", docx: "<p>In Word</p>" }, metric: { template: "<p>Page</p>", docx: "<p>Word</p>" } },
      { templates: { document: "<report-flow><theme-part /><report-body /></report-flow>", part: "<p>A part</p>", "part.docx": "<p>A part for Word {{ output.format }}</p>", footer: "<p>Foot</p>" } },
    );
    const body = doc(cmp("theme-box", {}), cmp("metric", {}));
    expect(await word(body, code)).toBe("A part for Word docx\nIn Word\nWord");
    expect(words(await ssr(() => renderThemeDocument(context(code), body)))).toBe("A part On the page Page");
  });

  it("can be all that there is of the document", async () => {
    const code = pack({}, { templates: { "document.docx": "<report-flow><p>First</p><report-body /></report-flow>" } });
    expect(await word(doc(p("Text")), code)).toBe("First\nText");
    expect(pageTemplates(context(code), null)("footer", { index: 1, kind: "body", number: 1, total: 1 })).toBeUndefined();
  });
});

describe("the trace", () => {
  const code = pack({ box: { template: "<p>\n  <b>x</b>\n</p>" } }, { templates: { document: '<report-page>\n  <theme-part />\n  <theme-box /></report-page>\n<report-flow><i /></report-flow>', part: "\n<u />" } });
  it("says for every element which line it was written on", async () => {
    const from = async (trace: boolean) => [...(await ssr(() => renderThemeDocument(context(code, { trace }), null))).matchAll(/<(\w+)[^>]* data-from="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(await from(true)).toEqual(["div templates/document.vue:1", "u templates/part.vue:2", "p components/box.vue:1", "b components/box.vue:2", "div templates/document.vue:4", "i templates/document.vue:4"]);
    expect(await from(false)).toEqual([]);
  });
});

describe("the check of a theme", () => {
  const check = (code: object, library: string[] = []) => checkThemeCode(parseThemeTokens({ code }), [...BUILTIN_COMPONENT_NAMES, ...library]).map((i) => `${i.file}:${i.line}:${i.column} ${i.message}`);
  const args = [{ key: "items", label: "Items", kind: "rows", columns: [{ key: "name", label: "Name", kind: "text" }] }, { key: "from", label: "From", kind: "number", default: 1, min: 0 }] as never;

  it("finds nothing wrong with what works", () => {
    const code = pack({ metric: { template: "<div><metric /><stamp /><theme-box /><theme-part /></div>", css: ".a { color: red }" }, box: { template: "<p v-for=\"i in items\">{{ i.name }}</p>", args, docx: "<p>{{ output.format }}</p>" } }, { templates: { part: "<theme-box />", "part.docx": "<b />" } });
    expect(check(code, ["stamp"])).toEqual([]);
  });

  it("names the file and the line of what doesn't compile", () => {
    expect(check(pack({ metric: { template: "<p>\n  <nope-it />\n</p>", css: "a {}" } }))[0]).toMatch(/^components\/metric\.vue:2:3 Unknown element or component/);
    expect(check(pack({ box: { template: "<b />", docx: "<p>\n{{ 1 + }}</p>" } }))[0]).toMatch(/^components\/box\.docx\.vue:2/);
    expect(check(pack({ box: { template: "<p />\n<p>\n  {{ s.none }}</p>" } }))).toEqual(["components/box.vue:3:3 s.none isn't declared in settings.json"]);
    expect(check(pack({ box: { template: "\n" }, metric: {} }))).toEqual(["components/box.vue:1:1 This file is missing or empty", "components/metric.vue:1:1 This file is missing or empty"]);
    expect(check(pack({ box: { template: "<b />\n", css: ".a {\n  color: {{ s.x }}\n}" } }))[0]).toMatch(/^components\/box\.vue:5:1 The CSS of a component can't have/);
    expect(check(pack({ box: { template: "<style>a {}</style><p />" } }))[0]).toContain("CSS goes in one <style> at the end of the file");
    expect(check(pack({}, { templates: { header: "<style>a {}</style>" } }))[0]).toContain("CSS goes in styles.css");
    expect(check(pack({}, { templates: { "part.docx": "<b />" } }))).toEqual(["part.docx:1:1 There is no part.vue for this to stand in for in Word"]);
    expect(check(pack({ box: { template: "<report-page />" } }))[0]).toContain("<report-page> doesn't work in a component");
    expect(check(pack({ box: { template: "<theme-bax />" } }, { templates: { part: "<b />" } }))[0]).toBe('components/box.vue:1:1 There\'s no template or component called "bax" for <theme-bax>. Templates: part. Components: box');
    expect(check({ ...pack({}), components: {}, templates: { header: "<theme-box />" } })[0]).toContain('There\'s no template called "box"');
    // A component of the library works in every theme, so it can't need one.
    expect(compileCustomTemplate("<theme-box />", { componentNames: ["theme-box"] }).ok).toBe(true);
  });

  it("draws them over reports and with properties that people can have", () => {
    const at = (template: string, more = {}) => check(pack({ box: { template, args, ...more } }));
    expect(at("<p>\n{{ findings[0].title }}</p>")).toEqual(['components/box.vue:2:1 cannot read "title" of undefined (in a report without findings)']);
    expect(at("<p>{{ items[0].name }}</p>")).toEqual(['components/box.vue:1:4 cannot read "name" of undefined']);
    expect(at('<p v-if="items.length">{{ items[29].name }}</p>')).toEqual(['components/box.vue:1:24 cannot read "name" of undefined (with a row that has nothing in it)']);
    expect(at('<p v-if="items.length > 9">{{ nope.a }}</p>')).toEqual([expect.stringMatching(/\(with a lot filled in\)$/)]);
    expect(at("<b />", { docx: "<p>{{ nope.a }}</p>" })).toEqual(['components/box.docx.vue:1:4 cannot read "a" of undefined (in Word)']);
    expect(at('<p v-if="output.format === \'docx\'">{{ nope.a }}</p>')).toEqual([expect.stringMatching(/\(in Word\)$/)]);
    expect(check(pack({}, { templates: { header: "<b />", "header.docx": "<b>{{ nope.a }}</b>" } }))).toEqual(['header.docx:1:4 cannot read "a" of undefined (in Word)']);
  });

  it("finds components that end up in themselves, before a report has them", () => {
    expect(check(pack({ box: { template: "<p />\n<theme-box />" } }))).toEqual(["components/box.vue:2:1 <theme-box> can't contain itself"]);
    expect(check(pack({ box: { template: "<theme-part />" } }, { templates: { part: "<b />\n <theme-box />" } }))).toEqual(["part:2:2 <theme-box> can't contain itself"]);
    const round = pack({ metric: { template: "<theme-frame />" }, frame: { template: "<metric />" } });
    expect(check(round)).toEqual(["components/metric.vue:1:1 <theme-frame> can't contain itself. It has <metric>, which has it again"]);
    const deep = pack({ aa: { template: "<theme-bb />" }, bb: { template: "<theme-cc />" }, cc: { template: "<theme-dd />" }, dd: { template: "<b />" } });
    expect(check(deep)).toEqual(["components/cc.vue:1:1 Components are nested too deeply (limit 3): <theme-dd> is in <theme-cc> in <theme-bb> in <theme-aa>"]);
    expect(check(pack({ box: { template: "<b />", docx: "<theme-box />" } }))).toEqual(["components/box.docx.vue:1:1 <theme-box> can't contain itself"]);
  });
});

describe("components of the organisation that a theme's components use", () => {
  const library = ["my-stamp", "my-box", "other"].map((name) => ({ name, label: name, args: [], template: name === "my-box" ? "<my-stamp />" : "<b />" }));
  const code = parseThemeTokens({ code: pack({ metric: { template: "<my-box />", docx: "<my-stamp/>" } }, { templates: { header: "<other />" } }) }).code!;

  it("go with the theme, and keep fitting under another name", () => {
    expect(usedComponents(code, library)).toEqual(["my-box", "my-stamp", "other"]);
    const renamed = renameThemeComponents(code, new Map([["my-box", "my-box-2"], ["my-stamp", "my-stamp-2"]]));
    expect(renamed.components!.metric).toMatchObject({ template: "<my-box-2 />", docx: "<my-stamp-2/>" });
    expect(renamed.templates.header).toBe("<other />");
    expect("components" in renameThemeComponents({ ...code, components: undefined }, new Map())).toBe(true);
  });

  it("are drawn by them", async () => {
    expect(await one("metric", code, {}, { library })).toContain("sk-custom--my-stamp");
  });
});

describe("a component of a theme that is copied to the organisation", () => {
  const code = pack(
    {
      "severity-summary": { template: '<p v-for="x in component.figures" :style="{ color: x.color }">{{ x.label }} {{ x.count }}</p>\n<b>{{ component.values.show }}</b>', css: "p { margin: 0 }" },
      "findings-table": { template: '<table data-flow><tr v-for="f in component.findings"><td>{{ f.ref }}</td></tr></table>' },
      timeline: { template: "<p>{{ component.items.length }}</p>", docx: "<p>Word</p>" },
      stamp: { template: "<p :title=\"props.s\">{{ upper(title) }} {{ report.findings.map(s => s.ref).join() }} {{ theme.primary }}</p>", args: [{ key: "title", label: "Title", kind: "text", default: "Draft" }] },
      needy: { template: '<div><theme-stamp /><theme-line :value="1" /><quote /><report-rich v-for="f in findings" :content="f.description" /><i :style="{ color: s.accent, width: tokens.page.width }">{{ chrome("{title}") }} {{ sections.length }}</i></div>' },
      broken: { template: "<p>{{ 1 + }}</p>" },
    },
    { templates: { line: "<hr />" }, groups: [{ title: "Look", fields: [{ key: "accent", label: "Accent", type: "color", default: "#123456" }] }] },
  );
  const parsed = parseThemeTokens({ code }).code!;
  const copied = async (name: string, props = {}) => {
    const { component, needs, loses } = themeComponentForLibrary(parsed, name)!;
    const library = [component];
    expect(needs).toEqual([]);
    expect(component.template.length).toBeGreaterThan(0);
    return { loses, html: (await one(component.name, null, props, { library })).replaceAll(component.name, name), flow: context(null, { library }).components.find((c) => c.name === component.name)!.flow };
  };

  it("looks the same there, with any theme", async () => {
    const summary = await copied("severity-summary");
    expect(words(summary.html)).toBe("Critical 0 High 1 Medium 1 Low 1 Informational 1 all");
    expect(summary.html).toBe(await one("severity-summary", code));
    expect(summary).toMatchObject({ loses: [], flow: false });
    expect(words((await copied("stamp", { title: "Final" })).html)).toMatch(/^FINAL F-01/);
  });

  it("still goes on over pages, and says what stays behind", async () => {
    expect((await copied("findings-table")).flow).toBe(true);
    expect((await copied("timeline")).loses).toEqual([expect.stringContaining("template for Word")]);
  });

  it("says what it can't have there", () => {
    expect(themeComponentForLibrary(parsed, "needy")!.needs).toEqual([
      expect.stringContaining("setting Accent (s.accent)"),
      expect.stringContaining("findings, which only a theme has"),
      expect.stringContaining("(tokens)"),
      expect.stringContaining("sections, which"),
      expect.stringContaining("chrome()"),
      expect.stringContaining("component <theme-stamp>"),
      expect.stringContaining("template <theme-line>"),
      expect.stringContaining("<report-rich>"),
    ]);
    expect(themeComponentForLibrary(parsed, "broken")!.needs).toHaveLength(1);
    expect(themeComponentForLibrary(parsed, "nothing")).toBeNull();
  });
});

it("knows what is in a report without mounting anything", async () => {
  const warn = vi.spyOn(console, "warn");
  await ssr(() => h(DocumentBody, { doc: doc(cmp("theme-box", {})), ctx: context(pack({ box: { template: "<b>In the text</b>" } })) }));
  expect(warn).not.toHaveBeenCalled();
});
