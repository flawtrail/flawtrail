import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { BUILTIN_COMPONENT_NAMES, parseThemeTokens, type DocNode } from "@flawtrail/core";
import {
  BUILTIN_COMPONENTS,
  ContinuousDocument,
  createRenderContext,
  fontFaceCss,
  niceTicks,
  themeVars,
} from "../src/index";
import { buildComponentRegistry, compileCustomTemplate, sanitizeComponentCss } from "../src/custom/index";

const doc: DocNode = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Summary" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Revenue " },
        { type: "text", text: "grew", marks: [{ type: "bold" }] },
        { type: "text", text: " — see " },
        { type: "text", text: "here", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
        { type: "text", text: " and " },
        { type: "componentInline", attrs: { name: "status", props: { status: "at_risk" } } },
      ],
    },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Numbers" }] },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Q" }] }] }] },
        { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Q1" }] }] }] },
      ],
    },
    { type: "componentBlock", attrs: { name: "metric", props: { label: "Margin", value: "18.4", unit: " %" } } },
    { type: "componentBlock", attrs: { name: "nope", props: {} } },
    { type: "codeBlock", attrs: { language: "typescript" }, content: [{ type: "text", text: "const a = 1;" }] },
  ],
};

async function render(d: DocNode, components = BUILTIN_COMPONENTS, numbered = true, todoWords?: string[]) {
  const tokens = parseThemeTokens({ typography: { numberedHeadings: numbered } });
  const ctx = createRenderContext({ tokens, components, meta: { title: "Q4 review", language: "en" }, todoWords });
  const app = createSSRApp({ render: () => h(ContinuousDocument, { doc: d, ctx }) });
  return renderToString(app);
}

describe("document renderer", () => {
  it("highlights what is still to be written in a draft, and only there", async () => {
    const unfinished: DocNode = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Runs [TODO: " }, { type: "text", text: "which", marks: [{ type: "bold" }] }, { type: "text", text: "] of it" }] },
        { type: "codeBlock", attrs: { language: "bash" }, content: [{ type: "text", text: "# TODO: theirs" }] },
      ],
    };
    const draft = await render(unfinished, BUILTIN_COMPONENTS, false, ["TODO"]);
    expect(draft).toContain('Runs <mark class="sk-todo">[TODO: </mark><mark class="sk-todo"><strong>which</strong></mark><mark class="sk-todo">]</mark> of it');
    expect(draft.match(/sk-todo/g)).toHaveLength(3);
    const delivered = await render(unfinished, BUILTIN_COMPONENTS, false);
    expect(delivered).toContain("Runs [TODO: <strong>which</strong>] of it");
    expect(delivered).not.toContain("sk-todo");
  });

  it("renders headings with ids and numbers, marks and safe links", async () => {
    const html = await render(doc);
    expect(html).toContain('id="h-summary"');
    expect(html).toContain('<span class="sk-hnum">1</span>');
    expect(html).toContain('<span class="sk-hnum">1.1</span>');
    expect(html).toContain("<strong>grew</strong>");
    expect(html).not.toContain("javascript:");
  });

  it("puts header rows in thead so the paginator can repeat them", async () => {
    const html = await render(doc);
    expect(html).toMatch(/<thead><tr><th>.*Q.*<\/th><\/tr><\/thead><tbody><tr><td>/);
  });

  it("renders components, inline and block, and flags unknown ones", async () => {
    const html = await render(doc);
    expect(html).toContain("sk-c-status");
    expect(html).toContain("At risk");
    expect(html).toContain("sk-c-metric");
    expect(html).toContain("18.4");
    expect(html).toContain("Unknown component “nope”");
  });

  it("highlights code", async () => {
    const html = await render(doc);
    expect(html).toContain("hljs-keyword");
  });

  it("shows text as text, whatever is stored in its place", async () => {
    const node = { __v_isVNode: true, type: "img", shapeFlag: 1, patchFlag: 0, el: null, props: { src: "x", onerror: "alert(1)", innerHTML: "<b>x</b>" }, children: null };
    const text = [{ type: "text", text: node }] as unknown as DocNode[];
    for (const content of [text, [{ type: "paragraph", content: text }], [{ type: "codeBlock", content: text }], [{ type: "blockquote", content: text }]]) {
      const html = await render({ type: "doc", content } as DocNode);
      expect(html).not.toMatch(/<img|<b>|alert/);
    }
    const code = await render({ type: "doc", content: [{ type: "codeBlock", attrs: { language: "js fixed inset-0" }, content: [{ type: "text", text: "1" }] }] });
    expect(code).toContain('class="hljs"');
  });

  it("draws what numbers can't be drawn as something small", async () => {
    const cell = (attrs: object) => ({ type: "doc", content: [{ type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", attrs, content: [{ type: "paragraph" }] }] }] }] }) as DocNode;
    expect(await render(cell({ colspan: 1e9, rowspan: "x" }))).toMatch(/<td colspan="100">/);
    expect((await render(cell({ colspan: 1e9, colwidth: Array(100).fill(5) }))).match(/<col /g)).toHaveLength(100);
    // Each of these cells is a hundred columns. Adding all of them up for every one would take minutes.
    const wide = { type: "tableCell", attrs: { colspan: 100, colwidth: Array(100).fill(5) } };
    const start = performance.now();
    expect(await render({ type: "doc", content: [{ type: "table", content: [{ type: "tableRow", content: Array(2000).fill(wide) }] }] })).not.toContain("<col ");
    expect(performance.now() - start).toBeLessThan(2000);
    for (const [min, max] of [[-1e308, 1e308], [0, 5e-324], [1e16, 1e16 + 2], [0, Infinity], [-1.7e308, 0]] as const) {
      const { ticks } = niceTicks(min, max);
      expect(ticks.length).toBeLessThan(25);
      expect(ticks.every(Number.isFinite)).toBe(true);
    }
    expect(niceTicks(0, 87).ticks).toEqual([0, 25, 50, 75, 100]);
  });

  it("shows no picture from another site, however its address is written", async () => {
    const picture = (src: string) => render({ type: "doc", content: [{ type: "image", attrs: { src } }] });
    expect(await picture("/api/assets/x")).toContain('src="/api/assets/x"');
    for (const src of ["https://evil.example/x", "//evil.example/x", "/\\evil.example/x", "/\t/evil.example/x", "\n/\r\n/evil.example/x", "/\t\\evil.example/x"]) expect(await picture(src), JSON.stringify(src)).not.toContain("evil");
  });

  it("omits numbers when the theme turns them off", async () => {
    const html = await render(doc, BUILTIN_COMPONENTS, false);
    expect(html).not.toContain("sk-hnum");
  });
});

describe("theme css", () => {
  it("maps tokens to variables", () => {
    const vars = themeVars(parseThemeTokens({ colors: { primary: "#123456" }, page: { size: "A4" } }));
    expect(vars["--d-primary"]).toBe("#123456");
    expect(vars["--d-page-w"]).toBe("210mm");
    expect(vars["--d-content-w"]).toBe(`${210 - 24 - 22}mm`);
  });
  it("emits @font-face for uploaded fonts without breaking out of the url", () => {
    const css = fontFaceCss(parseThemeTokens({ fonts: { custom: [{ family: "Brand Sans", assetId: "a1)x", format: "woff2", weight: "400", style: "normal" }] } }));
    expect(css).toContain("@font-face");
    expect(css).not.toContain("a1)x");
  });
});

describe("custom components", () => {
  it("knows every built-in name the server reserves", () => {
    expect(BUILTIN_COMPONENTS.map((c) => c.name).sort()).toEqual([...BUILTIN_COMPONENT_NAMES].sort());
  });

  const src = {
    name: "kpi-list",
    label: "KPI list",
    args: [
      { key: "title", label: "Title", kind: "text", default: "KPIs" },
      { key: "rows", label: "Rows", kind: "rows", columns: [{ key: "name", label: "Name", kind: "text" }, { key: "v", label: "Value", kind: "number" }], default: [{ name: "A", v: 2 }, { name: "B", v: 3 }] },
    ],
    template: `<div><h4>{{ title }}</h4><p v-for="r in rows">{{ r.name }}: {{ formatNumber(r.v * 1000) }}</p><p>Total {{ sum(rows, r => r.v) }} for {{ doc.title }}</p><metric label="Inner" :value="string(rows.length)" /></div>`,
    css: ".x { color: red }",
  };

  it("compiles and renders with typed props, helpers and nested built-ins", async () => {
    const registry = buildComponentRegistry(BUILTIN_COMPONENTS, [src]);
    const html = await render({ type: "doc", content: [{ type: "componentBlock", attrs: { name: "kpi-list", props: {} } }] }, registry);
    expect(html).toContain("sk-custom--kpi-list");
    expect(html).toContain("<h4>KPIs</h4>");
    // The component's CSS ships with the document, nested under its wrapper.
    expect(html).toContain("@scope (.sk-doc .sk-custom--kpi-list) {");
    expect(html).toContain(".x { color: red }");
    expect(html).toContain("A: 2,000");
    expect(html).toContain("Total 5 for Q4 review");
    expect(html).toContain("sk-c-metric");
  });

  it("rejects unsafe templates at compile time", () => {
    for (const bad of [
      "<script>alert(1)</script>",
      '<div @click="x">x</div>',
      '<div v-html="x"></div>',
      '<a href="javascript:alert(1)">x</a>',
      '<img onerror="x" src="a.png">',
      "<div>{{ constructor.constructor('x')() }}</div>",
      "<iframe src='https://example.com'></iframe>",
    ]) {
      const r = compileCustomTemplate(bad, { componentNames: [] });
      expect(r.ok, bad).toBe(false);
    }
  });

  it("never reaches prototypes at runtime", async () => {
    const registry = buildComponentRegistry(BUILTIN_COMPONENTS, [
      { name: "probe", label: "Probe", args: [], template: `<span>{{ doc["__proto__"] }}{{ props["constructor"] }}</span>` },
    ]);
    const html = await render({ type: "doc", content: [{ type: "componentBlock", attrs: { name: "probe", props: {} } }] }, registry);
    expect(html).toContain("sk-cmp-error");
    expect(html).not.toContain("function");
  });

  it("stops runaway loops with a budget", async () => {
    const registry = buildComponentRegistry(BUILTIN_COMPONENTS, [
      { name: "loop", label: "Loop", args: [], template: `<div><template v-for="i in 1000"><span v-for="j in 1000">{{ j }}</span></template></div>` },
    ]);
    const html = await render({ type: "doc", content: [{ type: "componentBlock", attrs: { name: "loop", props: {} } }] }, registry);
    expect(html).toContain("sk-cmp-error");
  });

  it("sanitizes CSS: no remote urls, no breaking out of scope", () => {
    const css = sanitizeComponentCss("} body { background: url(https://evil.example/x.png) } @import 'x';");
    expect(css).not.toContain("evil");
    expect(css).not.toContain("@import");
    expect(css.startsWith("}")).toBe(false);
  });
});
