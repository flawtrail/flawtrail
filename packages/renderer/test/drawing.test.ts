// @vitest-environment happy-dom
import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it } from "vitest";
import { createSSRApp, h, type VNodeChild } from "vue";
import { renderToString } from "vue/server-renderer";
import { SAMPLE_META, SAMPLE_REPORT_DATA, THEME_CODE_FORMAT, build, parseThemeTokens, type DocNode } from "@flawtrail/core";
import { ComponentHost, checkThemeCode, createRenderContext, reportComponents } from "../src/index";
import { renderThemeDocument } from "../src/theme/engine";

// What a template has for drawing, and the gauge.

loadTexts();
const { doc, h: heading, p } = build;

const context = (code: object | null) => {
  const tokens = parseThemeTokens({ code });
  return createRenderContext({ tokens, meta: SAMPLE_META, report: SAMPLE_REPORT_DATA, components: reportComponents(tokens, []) });
};
const ssr = async (nodes: () => VNodeChild) => (await renderToString(createSSRApp({ render: () => h("div", [nodes()]) }))).replace(/<!--[\s\S]*?-->/g, "").replaceAll("&quot;", '"');
const print = (template: string, content: DocNode | null = null) => ssr(() => renderThemeDocument(context({ format: THEME_CODE_FORMAT, templates: { document: `<report-page>${template}</report-page>` }, settings: { groups: [] } }), content));
const say = async (expression: string) => /<p>([\s\S]*)<\/p>/.exec(await print(`<p>{{ ${expression} }}</p>`))![1]!;

describe("helpers for drawing", () => {
  it("draw pieces of a ring clockwise from the top", async () => {
    expect(await say("arc(50, 50, 40, 0, 0.25)")).toBe("M50,10 A40,40 0 0 1 90,50 L50,50 Z");
    expect(await say("arc(50, 50, 40, 0, 0.25, 20)")).toBe("M50,10 A40,40 0 0 1 90,50 L70,50 A20,20 0 0 0 50,30 Z");
    // More than half needs the long way round.
    expect(await say("arc(50, 50, 40, 0, 0.75)")).toBe("M50,10 A40,40 0 1 1 10,50 L50,50 Z");
    // The other way round is the same piece, and nothing is nothing.
    expect(await say("arc(50, 50, 40, 0.25, 0) === arc(50, 50, 40, 0, 0.25)")).toBe("true");
    expect(await say("arc(50, 50, 40, 0.3, 0.3)")).toBe("");
  });

  it("draw a whole turn, which one arc can't", async () => {
    expect(await say("arc(50, 50, 40, 0, 1)")).toBe("M50,10 A40,40 0 0 1 50,90 A40,40 0 0 1 50,10 Z");
    expect(await say("arc(50, 50, 40, 0, 3) === arc(50, 50, 40, 0, 1)")).toBe("true");
    const ring = await say("arc(50, 50, 40, 0, 1, 20)");
    expect(ring!.match(/Z/g)).toHaveLength(2);
    expect(ring).toContain("A20,20 0 0 0");
  });

  it("draw a ring with a piece for each severity, also when one of them has all findings", async () => {
    const ring = async (severities: string[]) =>
      [...(await print(`<svg><path v-for="x in severityCounts([${severities.map((s) => `{ severity: '${s}' }`).join()}])" :d="arc(50, 50, 40, x.from, x.to, 20)" :data-of="x.severity" /></svg>`)).matchAll(/<path d(?:="([^"]*)")? data-of="(\w+)"/g)].map((m) => [m[2], m[1] ?? ""]);
    const whole = await say("arc(50, 50, 40, 0, 1, 20)");
    expect(await ring(["high", "high", "high"])).toEqual([["critical", ""], ["high", whole], ["medium", ""], ["low", ""], ["info", ""]]);
    expect((await ring(["info"])).at(-1)).toEqual(["info", whole]);
    expect(await ring(["critical", "low", "low", "low"])).toEqual([["critical", await say("arc(50, 50, 40, 0, 0.25, 20)")], ["high", ""], ["medium", ""], ["low", await say("arc(50, 50, 40, 0.25, 1, 20)")], ["info", ""]]);
    expect((await ring([])).every(([, d]) => d === "")).toBe(true);
  });

  it("find points on a circle, and do the sums", async () => {
    expect(await say("[0, 0.25, 0.5, 0.75].map(q => string(point(10, 10, 5, q).x) + ' ' + point(10, 10, 5, q).y).join()")).toBe("10 5,15 10,10 15,5 10");
    expect(await say("[round(sin(PI / 2), 3), round(cos(PI), 3), clamp(0, 7, 5), clamp(0, -7, 5), clamp(0, 3, 5)].join()")).toBe("1,-1,5,0,3");
  });

  it("make text fit, with an estimate", async () => {
    const text = (t: string) => `fitSize("${t}", 100, 30, 8)`;
    const [short, long, thin, small] = (await say(`[${["Ab", "Portal test for Kelpie", "illicit illicit illicit", "x".repeat(500)].map(text).join()}].join()`)).split(",").map(Number);
    expect(short).toBe(30);
    expect(long).toBeGreaterThan(8);
    expect(long).toBeLessThan(12);
    expect(thin).toBeGreaterThan(long!);
    expect(small).toBe(8);
  });

  it("sort findings into groups, and count them with their colors", async () => {
    expect(await say("groupBy(report.findings, 'severity').map(g => g.key + g.items.length).join()")).toBe("high1,medium1,low1,info1");
    expect(await say("groupBy([1, 2, 3, 4], n => n % 2 ? 'odd' : 'even').map(g => g.key + ':' + g.items.join('+')).join()")).toBe("odd:1+3,even:2+4");
    expect(await say("severityCounts(findings).map(s => s.label + s.count + ' ' + s.share).join()")).toBe("Critical0 0,High1 0.25,Medium1 0.25,Low1 0.25,Informational1 0.25");
    expect(await say("severityCounts([]).map(s => s.count + s.share).join()")).toBe("0,0,0,0,0");
    expect(await say("severityCounts(findings)[1].color === theme.severity.high")).toBe("true");
    expect(await say("contrast('#000', '#ffffff')")).toBe("21");
  });

  it("give what a built-in component works out", async () => {
    expect(await say("builtin('severity-summary').figures.map(s => s.count).join()")).toBe("0,1,1,1,1");
    expect(await say("builtin('progress', { value: 30, max: 40 }).share")).toBe("0.75");
    expect(await say("builtin('progress', { value: 30 }).values.max")).toBe("100");
  });
});

describe("sections with a role", () => {
  const h1 = (title: string, role?: string) => { const n = heading(1, title); return role ? { ...n, attrs: { ...n.attrs, role } } : n; };
  const report = doc(h1("Overview", "executive-summary"), p("Two risks."), h1("Details"), p("More."), h1("Ratings", "appendix"), p("How."), h1("Log", "appendix"), p("When."), h1("Odd", "nonsense"), p("Odd."));

  it("can be told apart in a template, whatever they are called", async () => {
    expect(await print('<p v-for="x in sections">{{ x.title }}: {{ x.role || "none" }}</p>', report)).toContain("<p>Overview: executive-summary</p><p>Details: none</p><p>Ratings: appendix</p><p>Log: appendix</p><p>Odd: none</p>");
  });

  it("are printed by their role", async () => {
    const texts = async (tag: string) => [...(await print(tag, report)).matchAll(/<p[^>]*>([^<]+)<\/p>/g)].map((m) => m[1]);
    expect(await texts('<report-body role="executive-summary" />')).toEqual(["Two risks."]);
    expect(await texts('<report-body role="appendix" />')).toEqual(["How.", "When."]);
    expect(await texts('<report-body role="scope" />')).toEqual([]);
    expect(await texts('<report-body :role="sections[0].role" />')).toEqual(["Two risks."]);
    expect(await texts('<report-body :role="sections[1].role" />')).toEqual([]);
    expect(await texts('<template v-for="x in sections"><report-body v-if="x.role !== \'appendix\'" :section="x.id" /></template>')).toEqual(["Two risks.", "More.", "Odd."]);
  });

  it("look like the report's text on a page of the theme's own, and come as they are in a flow", async () => {
    expect(await print('<report-body role="executive-summary" />', report)).toContain('<div class="sk-prose"><h1');
    const flow = await ssr(() => renderThemeDocument(context({ format: THEME_CODE_FORMAT, templates: { document: '<report-page><p>1</p></report-page><report-flow><report-body role="executive-summary" /></report-flow>' }, settings: { groups: [] } }), report));
    expect(flow).not.toContain("sk-prose");
    expect(flow).toContain("Two risks.");
  });

  it("have roles that exist", () => {
    const issues = checkThemeCode(parseThemeTokens({ code: { format: THEME_CODE_FORMAT, templates: { document: '<report-flow>\n<report-body role="summary" /></report-flow>' }, settings: { groups: [] } } }), []);
    expect(issues).toEqual([expect.objectContaining({ file: "document", line: 2, message: expect.stringContaining("role is one of executive-summary, introduction") })]);
  });
});

describe("a gauge", () => {
  const gauge = (props: object) => ssr(() => h(ComponentHost, { name: "chart", props: { type: "gauge", ...props }, inline: false, ctx: context(null) }));

  it("shows the first row on half a ring", async () => {
    const html = await gauge({ title: "Score", unit: " p", max: 200, rows: [{ label: "This year", value: 100 }, { label: "Not this", value: 7 }] });
    expect(html).toContain('aria-label="Score, This year, 100 p / 200 p"');
    // From the left: the track to the right, and half of that to the top.
    const [track, value] = [...html.matchAll(/<path d="M2,(\d+) A\S+ 0 0 1 ([\d.]+),([\d.]+) L/g)].map((m) => m.slice(1).map(Number));
    expect(track).toEqual([track![0], (track![0]! - 2) * 2 + 2, track![0]]);
    expect(value).toEqual([track![0], track![0], 2]);
    expect(html).not.toContain("Not this");
  });

  it("stays inside its scale", async () => {
    const paths = async (value: unknown) => [...(await gauge({ rows: [{ label: "x", value }] })).matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]);
    const [track, full] = await paths(500);
    expect(full).toBe(track);
    for (const nothing of [-3, 0]) expect(await paths(nothing)).toEqual([track]);
  });
});
