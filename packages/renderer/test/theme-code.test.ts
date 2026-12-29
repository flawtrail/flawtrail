// @vitest-environment happy-dom
import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it } from "vitest";
import { createSSRApp, h, type VNodeChild } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  COVER_LAYOUTS,
  SAMPLE_DOCUMENT,
  SAMPLE_META,
  SAMPLE_REPORT_DATA,
  SAMPLE_SECTIONS,
  STANDARD_THEME_CODE,
  THEME_CODE_FORMAT,
  THEME_TOKEN_FIELDS,
  composeReport,
  contrast,
  parseThemeTokens,
  readToken,
  safeParseThemeTokens,
  themeAssetIds,
  type ThemeCode,
} from "@flawtrail/core";
import { BUILTIN_COMPONENTS, ComponentHost, ContinuousDocument, CoverPage, DocumentBody, TocList, checkThemeCode, cssWithPlaces, highlightCode, createRenderContext, reportComponents } from "../src/index";
import { chromeBar } from "../src/layout/chrome";
import { pageTemplates, renderThemeDocument, themeCodeCss } from "../src/theme/engine";
import { STARTER_EXAMPLES, buildComponentRegistry } from "../src/custom/index";
import { BUILT_IN, codeOf, tokensOf } from "./built-in";

loadTexts();

const pack = (p: { templates?: Record<string, string>; styles?: string; groups?: unknown[] }) =>
  ({ format: THEME_CODE_FORMAT, templates: p.templates ?? {}, styles: p.styles ?? "", settings: { groups: p.groups ?? [] } }) as ThemeCode;
const context = (tokens: object, meta = {}, mode: "preview" | "print" = "preview") =>
  createRenderContext({ tokens: parseThemeTokens(tokens), meta: { ...SAMPLE_META, ...meta }, report: SAMPLE_REPORT_DATA, components: BUILTIN_COMPONENTS, mode });
const ssr = (nodes: () => VNodeChild) => renderToString(createSSRApp({ render: () => h("div", [nodes()]) }));
const names = BUILTIN_COMPONENTS.map((c) => c.name);
const page = { index: 2, kind: "body" as const, number: 2, total: 9 };

/** Markup without what doesn't matter: comments, attribute order, spacing between blocks. */
function normal(html: string): string {
  const box = document.createElement("div");
  // Where a line may be broken is left out too: a theme has no part for that.
  box.innerHTML = html.replace(/<!--[\s\S]*?-->|<wbr>/g, "");
  const walk = (n: Node): string => {
    if (n.nodeType === 3) return (n.textContent ?? "").replace(/\s+/g, " ");
    const el = n as HTMLElement;
    const attrs = Array.from(el.attributes, (a) => `${a.name}="${a.value.replace(/\s*([:;])\s*/g, "$1").replace(/;$/, "")}"`).filter((a) => a !== 'style=""' && !a.startsWith("def=")).sort().join(" ");
    return `<${el.tagName.toLowerCase()} ${attrs}>${Array.from(el.childNodes, walk).join("")}</>`;
  };
  return Array.from(box.childNodes, walk).join("").replace(/> /g, ">").replace(/ </g, "<");
}

describe("the standard package", () => {
  it.each(COVER_LAYOUTS)("prints the %s cover, contents and body like the built-in layout", async (layout) => {
    const look = {
      cover: { layout, image: { assetId: "img1" }, logoPosition: layout === "band" ? "bottom-right" : "top-left", footerText: "Not public", useInverseLogo: true },
      identity: { companyName: "Acme", logo: layout === "minimal" ? null : { assetId: "logo1" }, logoInverse: { assetId: "logo2" } },
    };
    const own = context({ ...look, code: STANDARD_THEME_CODE });
    const html = await ssr(() => renderThemeDocument(own, SAMPLE_DOCUMENT));
    const box = document.createElement("div");
    box.innerHTML = html.replace(/<!--[\s\S]*?-->/g, "");
    const parts = Array.from(box.firstElementChild!.children) as HTMLElement[];
    expect(parts.map((p) => p.dataset.sheet ?? p.dataset.flowSrc)).toEqual(["cover", "toc", "body"]);

    const builtin = context(look);
    const cover = document.createElement("div");
    cover.innerHTML = (await ssr(() => h(CoverPage, { ctx: builtin }))).replace(/<!--[\s\S]*?-->/g, "");
    expect(normal(parts[0]!.outerHTML.replace(' data-sheet="cover"', ""))).toBe(normal(cover.querySelector(".sk-cover")!.outerHTML));
    const toc = await ssr(() => h("div", [h(TocList, { doc: SAMPLE_DOCUMENT, ctx: builtin })]));
    expect(normal(`<div><div>${parts[1]!.innerHTML}</div></div>`)).toBe(normal(toc));
    const body = await ssr(() => h(DocumentBody, { doc: SAMPLE_DOCUMENT, ctx: builtin, idAttr: "data-hid" }));
    expect(normal(`<div><div class="sk-prose">${parts[2]!.innerHTML}</div></div>`)).toBe(normal(body));
  });

  it("prints every finding, header and footer like the built-in ones", async () => {
    for (const lang of ["en", "nb"]) {
      for (const f of SAMPLE_REPORT_DATA.findings) {
        const one = (code: ThemeCode | null) => ssr(() => h(ComponentHost, { name: "finding", props: { id: f.id }, inline: false, ctx: context({ code }, { language: lang }) }));
        expect(normal(await one(STANDARD_THEME_CODE))).toBe(normal(await one(null)));
      }
    }
    const tokens = { identity: { logo: { assetId: "l" } }, header: { showLogo: true, divider: true }, footer: { center: "{date}" } };
    const own = pageTemplates(context({ ...tokens, code: STANDARD_THEME_CODE }), SAMPLE_DOCUMENT);
    for (const part of ["header", "footer"] as const) {
      const builtin = chromeBar(document, context(tokens), page, part)!;
      expect(normal(own(part, page)!.map((n) => (n as HTMLElement).outerHTML).join(""))).toBe(normal(builtin.outerHTML));
    }
  });
});

describe("evidence", () => {
  it("colours requests and responses without changing a character of them", async () => {
    const raw = 'POST /api/x?a=<b> HTTP/1.1\r\nHost: a.example\r\nContent-Type: application/json\r\n\r\n{"note":"<img src=x>","n":1}\n\nend';
    for (const text of [raw, 'HTTP/1.1 200 OK\nServer: x', "not http at all", "", "GET /\n\n<p>hi</p>"]) {
      const box = document.createElement("div");
      box.innerHTML = await ssr(() => h("pre", highlightCode(text, "http")));
      expect(box.querySelector("pre")!.textContent!.replace(/\r/g, "")).toBe(text.replace(/\r/g, ""));
    }
    const html = await ssr(() => h("pre", highlightCode(raw, "http")));
    expect(html).toContain('<span class="hljs-keyword">POST</span>');
    expect(html).toContain('<span class="hljs-attr">Host</span>');
    expect(html).toContain('hljs-string');
    expect(html).not.toContain("<img");
  });
});

describe("theme code", () => {
  it("has a standard layout without problems, and every built-in setting it names exists", () => {
    const tokens = parseThemeTokens({ code: STANDARD_THEME_CODE });
    const components = buildComponentRegistry(BUILTIN_COMPONENTS, STARTER_EXAMPLES);
    expect(checkThemeCode(tokens, components.map((c) => c.name))).toEqual([]);
    for (const path of Object.keys(THEME_TOKEN_FIELDS)) expect(readToken(tokens, path), path).not.toBeUndefined();
  });

  it("gives templates their settings: set, default, or an empty value when what's stored doesn't fit", async () => {
    const code = pack({
      templates: { header: `<p>{{ s.name }}|{{ s.size }}|{{ s.on }}|{{ s.tint }}|{{ s.sides.length }}|{{ s.pic }}</p>` },
      groups: [{ title: "Own", fields: [
        { key: "name", label: "Name", type: "text", default: "Acme" },
        { key: "size", label: "Size", type: "number", default: 4, max: 10 },
        { key: "on", label: "On", type: "boolean", default: true },
        { key: "tint", label: "Tint", type: "color", default: "#112233" },
        { key: "sides", label: "Sides", type: "sides", default: "top,left" },
        { key: "pic", label: "Picture", type: "image" },
      ] }],
    });
    const text = (settings: object) => pageTemplates(context({ code, settings }), null)("header", page)!.map((n) => n.textContent).join("");
    expect(text({})).toBe("Acme|4|true|#112233|2|");
    expect(text({ name: "Nord", size: 99, on: false, tint: "red;}", sides: "", pic: "a1" })).toBe("Nord|10|false|#112233|0|/api/assets/a1");
    expect(themeAssetIds(parseThemeTokens({ code, settings: { pic: "a1" } }))).toEqual(["a1"]);
  });

  it("lets a theme make shades of a colour, and take a name apart in letters", async () => {
    const say = async (expression: string) => {
      const code = pack({ templates: { document: `<report-page><p>{{ ${expression} }}</p></report-page>` } });
      return (await ssr(() => renderThemeDocument(context({ code }), SAMPLE_DOCUMENT))).match(/<p>([^<]*)<\/p>/)![1]!;
    };
    expect(await say("mix('#000', '#ffffff', 0.2)")).toBe("#333333");
    expect(await say("readable('#5b3fd6', '#ffffff')")).toBe("#5b3fd6");
    expect(contrast(await say("readable('#f5c518', '#ffffff')"), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(await say("readable('#f5c518', '#ffffff', 2)"), "#ffffff")).toBeLessThan(3);
    expect(await say("letters('Åse 👩‍💻').join('|')")).toBe("Å|s|e| |👩‍💻");
    expect(await say("letters(null).length + letters(s).length")).toBe("0");
    expect(await say("onColor('#fc0')")).toBe(await say("onColor('#ffcc00')"));
  });

  it("rejects settings schemas that don't make sense, naming the field", () => {
    const bad = (field: object) => {
      const r = safeParseThemeTokens({ code: pack({ groups: [{ title: "G", fields: [field] }] }) });
      return r.success ? "" : `${r.error.issues[0]!.path.join(".")}: ${r.error.issues[0]!.message}`;
    };
    expect(bad({ token: "identity.companyName" })).toBe("");
    expect(bad({ token: "identity.nope" })).toContain("fields.0.token: isn't a built-in theme value");
    expect(bad({ key: "a", label: "A", type: "select" })).toContain("needs options");
    expect(bad({ key: "a", label: "A", type: "colour" })).toContain("fields.0.type");
    expect(bad({ key: "a", label: "A", type: "color", default: "red" })).toContain("fields.0.default");
    expect(bad({ key: "constructor", label: "A", type: "text" })).toContain("reserved");
    const twice = { key: "a", label: "A", type: "text" };
    expect(safeParseThemeTokens({ code: pack({ groups: [{ title: "G", fields: [twice, twice] }] }) }).success).toBe(false);
  });

  it("finds mistakes before they reach a report", () => {
    const check = (p: Parameters<typeof pack>[0]) => checkThemeCode(parseThemeTokens({ code: pack(p) }), names).map((i) => `${i.file}:${i.line} ${i.message}`);
    expect(check({ templates: { document: "<report-flow>\n<theme-nope />\n</report-flow>" } })[0]).toMatch(/^document:2 There's no template called "nope"/);
    expect(check({ templates: { document: "<p>Loose</p>" } })[0]).toContain("<p> is outside a page");
    expect(check({ templates: { document: "<report-flow><div><report-page /></div></report-flow>" } })[0]).toContain("can't be inside another element");
    expect(check({ templates: { header: "<p>{{ s.missing }}</p>" } })[0]).toContain("s.missing isn't declared");
    expect(check({ templates: { header: "<nope-widget />" } })[0]).toContain("Unknown element or component");
    expect(check({ styles: "a { color: {{ s.x }}; } {{#if doc.title}}" })[0]).toMatch(/^styles\.css:1 .*never closed/);
    expect(check({ templates: { header: "<p>{{ findings[0].title }}</p>" } })[0]).toContain("in a report without findings");
    expect(check({ templates: { document: "<theme-a />", a: "<theme-a />" } })[0]).toMatch(/^a:1 templates are nested too deeply/);
    expect(check({ templates: { header: '<div onclick="x()"><script>x()</script></div>' } }).length).toBeGreaterThan(0);
  });

  it("shows a broken template in the preview but refuses to print it", async () => {
    const code = pack({ templates: { finding: "<p>{{ nope.title }}</p>", header: "<p>{{ nope.title }}</p>" } });
    const one = await ssr(() => h(ComponentHost, { name: "finding", props: { id: SAMPLE_REPORT_DATA.findings[0]!.id }, inline: false, ctx: context({ code }) }));
    expect(one).toContain("Theme template finding, line 1: cannot read");
    expect(pageTemplates(context({ code }), null)("header", page)![0]!.textContent).toContain("Theme template header");
    expect(() => pageTemplates(context({ code }, {}, "print"), null)("header", page)).toThrow(/cannot read/);
  });

  it("prints findings inside a finding template with the built-in layout instead of repeating forever", async () => {
    const id = SAMPLE_REPORT_DATA.findings[0]!.id;
    const code = pack({ templates: { finding: `<section class="own"><finding id="${id}" /></section>` } });
    const html = await ssr(() => h(ComponentHost, { name: "finding", props: { id }, inline: false, ctx: context({ code }) }));
    expect(html.match(/class="own"/g)).toHaveLength(1);
    expect(html).toContain("sk-c-finding-meta");
  });

  it("escapes values, and never prints rich text as raw data", async () => {
    const code = pack({ templates: { finding: "<p>{{ finding.description }}{{ finding.title }}</p><report-rich :content=\"finding.description\" /><report-rich :content=\"finding.title\" />" } });
    const report = { ...SAMPLE_REPORT_DATA, findings: [{ ...SAMPLE_REPORT_DATA.findings[0]!, title: "<img src=x onerror=alert(1)>" }] };
    const ctx = createRenderContext({ tokens: parseThemeTokens({ code }), report, components: BUILTIN_COMPONENTS });
    const html = await ssr(() => h(ComponentHost, { name: "finding", props: { id: report.findings[0]!.id }, inline: false, ctx }));
    expect(html).toContain("<p>&lt;img src=x onerror=alert(1)&gt;</p>");
    expect(html.match(/onerror/g)).toHaveLength(1);
  });

  it("scopes the stylesheet to its own documents and keeps it from loading or leaking anything", async () => {
    const styles = `.a { color: {{ tokens.colors.primary }}; } } body { display: none } .b { background: url(https://evil.example/x.png) } .c { background: image-set("https://evil.example/y.png" 1x) } </style><script>x</script> @import "https://evil.example/z.css";`;
    const css = themeCodeCss(context({ colors: { primary: "#123456" }, code: pack({ styles }) }))!;
    expect(css.css).toContain("color: #123456");
    expect(css.css).toMatch(new RegExp(`^@scope \\(\\.sk-doc\\[data-theme-code="${css.scope}"\\]\\) \\{`));
    expect(css.css).not.toMatch(/evil|<|@import/);
    // The scope's own brace is the last one to close.
    let depth = 0;
    const closes = Array.from(css.css).flatMap((ch, i) => {
      depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
      return ch === "}" && depth === 0 ? [i] : [];
    });
    expect(closes).toEqual([css.css.length - 1]);
    const html = await ssr(() => h(ContinuousDocument, { doc: SAMPLE_DOCUMENT, ctx: context({ code: pack({ styles: '.x > .y::after { content: "a"; }' }) }) }));
    expect(html).toContain('.x > .y::after { content: "a"; }');
  });

  it("finds the file and line of each rule, in what is otherwise the same CSS", () => {
    const styles = [
      "/* { .not-this { } */",
      ".a, .b[title='{']",
      "{ color: red;",
      "  &:hover { color: {{ { a: '}' }.a ? 'blue' : tokens.colors.primary }} }",
      "}",
      "{{#each ['x', 'y'] as n}}",
      ".{{ n }} { --own: 1 }",
      "@media print { @supports (display: grid) {",
      "  .in-it { color: red } } }",
      "{{/each}}",
    ].join("\r\n");
    const box = { template: '<div class="box">\n</div>', css: ".box { color: red }\n\n.box p\n{ margin: 0 }" };
    const code = { ...pack({ styles }), components: { "risk-box": { label: "Risk box", ...box }, "severity-scale": { ...box } } } as unknown as ThemeCode;
    const tokens = parseThemeTokens({ code });
    const ctx = createRenderContext({ tokens, meta: SAMPLE_META, report: SAMPLE_REPORT_DATA, components: reportComponents(tokens, []) });
    const { theme, components } = cssWithPlaces(ctx);
    const places = (css: string) => [...css.matchAll(/((?:'[^']*'|[^{};'])*)\{\s*--from:"([^"]+)";/g)].map((m) => `${m[1]!.trim()} ${m[2]}`);
    expect(places(theme)).toEqual([".a, .b[title='{'] styles.css:2", "&:hover styles.css:4", ...["x", "y"].flatMap((n) => [`.${n} styles.css:7`, ".in-it styles.css:9"])]);
    expect(places(components)).toEqual(["severity-scale", "risk-box"].flatMap((n) => [`.box components/${n}.vue:4`, `.box p components/${n}.vue:6`]));
    const without = (css: string) => css.replace(/--from:"[^"]+";/g, "").replace(/^@scope \([^)]*\)/, "");
    expect(without(theme)).toBe(without(themeCodeCss(ctx)!.css));
    for (const theme of BUILT_IN) {
      const ctx = createRenderContext({ tokens: parseThemeTokens(theme.tokens), meta: SAMPLE_META, report: SAMPLE_REPORT_DATA, components: BUILTIN_COMPONENTS });
      expect(without(cssWithPlaces(ctx).theme), theme.id).toBe(without(themeCodeCss(ctx)?.css ?? ""));
    }
  });

  it("prints one section with the numbers it has in the whole report", async () => {
    const code = pack({ templates: { document: "<report-flow><report-body :section=\"sections[1].id\" /></report-flow>" } });
    const html = await ssr(() => renderThemeDocument(context({ code }), SAMPLE_DOCUMENT));
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('<span class="sk-hnum">2</span>');
  });

  it("lays Assurance out with its cover strip and contact page", async () => {
    const html = await ssr(() => renderThemeDocument(context({ code: codeOf("assurance"), settings: { contactEmail: "team@example.com" } }), SAMPLE_DOCUMENT));
    expect(html).toContain("as-strip");
    expect(html).toContain('href="mailto:team@example.com"');
    expect(html).toContain("Kari Nordmann");
  });
});

const [high, medium, low, info] = SAMPLE_REPORT_DATA.findings;
type Findings = typeof SAMPLE_REPORT_DATA.findings;
/** Hundreds of findings take 10 to 15 seconds. A busy machine can take twice as long. */
const LONG = 60_000;
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...[high!, medium!, low!, info!][i % 4]!, id: `f${i}`, number: i + 1, ref: `F-${i + 1}` }));
/** The pages of a built-in theme for these findings, and the sample's attack path when they have its steps. */
async function pagesOf(id: string, findings: Findings, { meta = {}, settings = {}, look = {}, ...data }: { meta?: object; settings?: object; look?: object; attackPaths?: typeof SAMPLE_REPORT_DATA.attackPaths } = {}) {
  const attackPaths = SAMPLE_REPORT_DATA.attackPaths.filter((p) => p.steps.every((s) => findings.some((f) => f.id === s.findingId)));
  const report = { ...SAMPLE_REPORT_DATA, findings, attackPaths, ...data };
  const ctx = createRenderContext({ tokens: parseThemeTokens({ ...tokensOf(id), identity: { companyName: "Fjord Security" }, ...look, settings }), meta: { ...SAMPLE_META, ...meta }, report, components: BUILTIN_COMPONENTS, mode: "print" });
  const box = document.createElement("div");
  box.innerHTML = (await ssr(() => renderThemeDocument(ctx, composeReport(SAMPLE_SECTIONS, report)))).replace(/<!--[\s\S]*?-->/g, "");
  return box;
}

describe("Fathom", () => {
  async function drawn(findings: Findings, meta = {}, settings = {}) {
    const box = await pagesOf("fathom", findings, { meta, settings });
    const chart = box.querySelector(".fa-chart")!;
    return { box, chart, dots: chart.querySelectorAll('circle[r="13"]'), scores: Array.from(chart.querySelectorAll("text[font-weight]"), (t) => t.textContent!.trim()) };
  }

  it("puts every finding on the chart and the attack path through those it uses", async () => {
    const { box, chart, dots, scores } = await drawn(SAMPLE_REPORT_DATA.findings);
    expect(dots).toHaveLength(4);
    expect(scores).toEqual(["31", "68", "65"]);
    const at = (i: number) => `${dots[i]!.getAttribute("cx")},${dots[i]!.getAttribute("cy")}`;
    // From the shore over medium and high to where they lead together. Dots go from the shallow to the deep.
    expect(chart.querySelector("polyline")!.getAttribute("points")!.split(" ").slice(1, -1)).toEqual([at(2), at(3)]);
    expect(box.querySelector(".fa-lead")!.textContent).toBe("4 findings, 1 of them high or critical.");
    expect(box.querySelector(".fa-map-note")!.textContent).not.toContain("more findings");
    expect((await drawn(SAMPLE_REPORT_DATA.findings, {}, { coverFindings: false })).dots).toHaveLength(0);
  });

  it("holds for a report with no findings, one, and hundreds", async () => {
    const none = await drawn([]);
    expect(none.dots).toHaveLength(0);
    expect(none.box.querySelector(".fa-glance, .fa-map-note")).toBeNull();
    expect((await drawn([medium!])).box.querySelector(".fa-lead")!.textContent).toBe("1 finding.");
    const lots = await drawn(many(400));
    expect(lots.dots.length).toBeGreaterThan(40);
    expect(new Set(Array.from(lots.dots, (d) => `${d.getAttribute("cx")},${d.getAttribute("cy")}`)).size).toBe(lots.dots.length);
    expect(lots.box.querySelector(".fa-map-note")!.textContent).toContain("There are more findings than fit on the chart: 400 in all.");
  }, LONG);

  it("says in words what a score is made of, for CVSS 3.1 and 4.0, in both languages", async () => {
    const says = async (f: object, language: string) => {
      const { box } = await drawn([{ ...high!, ...f }], { language });
      return Array.from(box.querySelectorAll(".fa-vector dl > div:not(.fa-vector-name)"), (d) => `${d.querySelector("dt")!.textContent}: ${d.querySelector("dd")!.textContent} ${d.querySelectorAll('[data-on="true"]').length}/${d.querySelectorAll("i").length}`);
    };
    expect(await says({}, "en")).toEqual(["Attack vector: Network 4/4", "Complexity: Low 2/2", "Privileges: Low 2/3", "User interaction: None 2/2", "Confidentiality: High 2/2", "Integrity: None 0/2", "Availability: None 0/2"]);
    // The worse of the system itself and those around it.
    const v4 = { cvss: { version: "4.0" as const, vector: "CVSS:4.0/AV:A/AC:L/AT:P/PR:N/UI:P/VC:H/VI:N/VA:N/SC:N/SI:L/SA:N", score: 5.9 } };
    expect(await says(v4, "nb")).toEqual(["Angrepsvektor: Nærliggende 3/4", "Kompleksitet: Lav 2/2", "Forutsetninger: Finnes 1/2", "Rettigheter: Ingen 3/3", "Medvirkning: Passiv 1/2", "Konfidensialitet: Høy 2/2", "Integritet: Lav 1/2", "Tilgjengelighet: Ingen 0/2"]);
  });
});

describe("Perimeter", () => {
  const rights = (f: Findings[number], pr: "N" | "L" | "H") => ({ ...f, cvss: { version: "3.1" as const, vector: `CVSS:3.1/AV:N/AC:L/PR:${pr}/UI:N/S:U/C:H/I:N/A:N`, score: 7 } });
  /** The doors of the plan, by number: where each stands. */
  const doors = (box: Element) => Object.fromEntries(Array.from(box.querySelectorAll('.pe-plan circle[r="36"]'), (c) => [c.nextElementSibling!.textContent!.trim(), [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))] as const]));
  const note = (box: Element) => box.querySelector(".pe-plan-note")!.textContent!.replace(/\s+/g, " ").trim();

  it("puts a finding in the wall its rights open, and the way in through those of the attack path", async () => {
    const box = await pagesOf("perimeter", SAMPLE_REPORT_DATA.findings);
    const at = doors(box);
    expect(Object.keys(at).sort()).toEqual(["1", "2", "3"]);
    // 2 needs no account and 1 does, so 2 comes first from the left. Both are on one line with the way in.
    expect(at[2]![0]).toBeLessThan(at[1]![0]);
    const way = box.querySelector('.pe-plan path[stroke="var(--d-secondary)"]')!.getAttribute("d")!;
    expect(way).toBe(`M-20 ${at[2]![1]}H${at[2]![0]}H${at[1]![0] + 72 - 250}V${at[1]![1]}H${at[1]![0]}H1200`);
    expect(note(box)).toContain("F-04 has no CVSS score, and so no door here.");
    expect(box.querySelector(".pe-title")!.textContent).toBe("How we got in");
    expect(Array.from(box.querySelectorAll(".pe-way li"), (li) => li.textContent)).toEqual(["Sign in with a reset link from an old email", high!.title, "Names, addresses and payment history of all 312 000 customers"]);
  });

  it("holds for hundreds of findings, for none, and for those without a CVSS score", async () => {
    const lots = await pagesOf("perimeter", many(400).map((f, i) => rights(f, (["N", "L", "H"] as const)[i % 3]!)));
    const at = Object.values(doors(lots));
    expect(at.length).toBeGreaterThan(30);
    // No number hides another, or is cut off.
    for (const [i, [x, y]] of at.entries()) {
      expect(Math.min(x, y, 2100 - x, 1500 - y)).toBeGreaterThan(38);
      for (const [x2, y2] of at.slice(i + 1)) expect(Math.hypot(x - x2, y - y2)).toBeGreaterThan(74);
    }
    expect(note(lots)).toContain(`There are ${400 - at.length} more doors than fit on the plan.`);

    const none = await pagesOf("perimeter", []);
    expect(doors(none)).toEqual({});
    expect(none.querySelector(".pe-brief")).toBeNull();
    expect(none.querySelector(".pe-statement-page")!.textContent).toContain("The test found nothing to report.");

    // Closed walls would say that nothing was found.
    const unrated = await pagesOf("perimeter", [{ ...high!, cvss: null }, info!]);
    expect(unrated.querySelector(".pe-plan")).toBeNull();
    expect(Array.from(unrated.querySelectorAll(".pe-tally li"), (li) => li.textContent!.trim())).toEqual(["1 High", "1 Informational"]);
  }, LONG);

  it("keeps the result off the cover when it's told to", async () => {
    const box = await pagesOf("perimeter", SAMPLE_REPORT_DATA.findings, { settings: { coverFindings: false } });
    expect(doors(box)).toEqual({});
    expect(note(box)).toBe("The words say who belongs where.");
  });

  it("says who can use a finding, for CVSS 3.1 and 4.0, in both languages", async () => {
    const who = async (vector: string, version: "3.1" | "4.0", language: string) => (await pagesOf("perimeter", [{ ...high!, cvss: { version, vector, score: 5 } }], { meta: { language } })).querySelector(".pe-who")!.textContent!.trim();
    expect(await who(high!.cvss!.vector, "3.1", "en")).toBe("Anybody with an account can do this over the network.");
    expect(await who(medium!.cvss!.vector, "3.1", "en")).toBe("Anybody can do this over the network. It takes a victim who plays along, and the right conditions.");
    expect(await who("CVSS:4.0/AV:P/AC:L/AT:P/PR:H/UI:N/VC:H/VI:N/VA:N/SC:N/SI:L/SA:N", "4.0", "nb")).toBe("Bare noen med særskilte rettigheter med maskinen i hendene kan gjøre dette. Det krever de rette forholdene.");
  });

  it("ends with a statement that counts what was fixed, and tells nothing of the findings", async () => {
    const box = await pagesOf("perimeter", [{ ...high!, status: "resolved" }, medium!, { ...low!, retest: { result: "failed", date: "2026-12-01", tester: "Jonas Berg", note: null } }]);
    const page = box.querySelector(".pe-statement-page")!;
    expect(page.querySelector(".pe-statement-what")!.textContent!.trim()).toBe("Fjord Security tested Customer portal for Fjellnett from 2 November 2026 to 13 November 2026.");
    expect(Array.from(page.querySelectorAll("tbody tr"), (tr) => Array.from(tr.children, (td) => td.textContent!.trim()).join(" "))).toEqual(["Critical 0 0", "High 1 1", "Medium 1 0", "Low 1 0", "Informational 0 0"]);
    for (const f of [high!, medium!, low!]) for (const said of [f.title, f.ref, ...f.affected]) expect(page.textContent).not.toContain(said);
    // Before anything is fixed there is no column of zeros.
    expect((await pagesOf("perimeter", [high!])).querySelectorAll(".pe-statement-page thead th")).toHaveLength(2);
  });
});

describe("Flawtrail", () => {
  const FOUND = "#db4439", FIXING = "#f0a830", FIXED = "#0e9a6b", KEPT = "#7d8299";
  const words = (el: Element | null) => el?.textContent!.replace(/\s+/g, " ").trim();
  const passed = { result: "passed" as const, date: "2026-12-01", tester: "Jonas Berg", note: null };
  async function drawn(findings: Findings, meta = {}, settings = {}) {
    const box = await pagesOf("flawtrail", findings, { meta, settings });
    // Each dot: where it is, how large, its colour, and what it says.
    const dots = Array.from(box.querySelectorAll(".fl-trail g"), (g) => {
      const [x, y] = g.getAttribute("transform")!.match(/[\d.]+/g)!.map(Number);
      const circle = g.querySelector("circle")!;
      return { x: x!, y: y!, r: Number(circle.getAttribute("r")), fill: circle.getAttribute("fill"), says: g.querySelector("text")?.textContent!.trim() ?? "tick" };
    });
    return { box, dots, note: words(box.querySelector(".fl-trail-note")), lead: words(box.querySelector(".fl-lead")) };
  }

  it("gives every finding a dot on the logo, with the colour of how far it has come", async () => {
    const all = SAMPLE_REPORT_DATA.findings;
    const first = await drawn(all);
    // The most serious one is the logo's own dot, and is drawn last.
    expect(first.dots.map((d) => d.says)).toEqual(["2", "3", "4", "1"]);
    expect(new Set(first.dots.map((d) => d.fill))).toEqual(new Set([FOUND]));
    expect(first.dots.map((d) => d.r)).toEqual([84, 70, 58, 260]);
    expect(first.note).toBe("Every dot is a finding, and the large one is the most serious. They turn green when the fix has been tested.");
    expect(first.lead).toBe("4 findings, all open.");

    const later = await drawn([{ ...all[0]!, status: "resolved", retest: passed }, { ...all[1]!, status: "ready_for_retest" }, { ...all[2]!, status: "in_progress" }, { ...all[3]!, status: "risk_accepted" }]);
    expect(later.dots.map((d) => [d.says, d.fill])).toEqual([["2", FIXING], ["3", FIXING], ["4", KEPT], ["tick", FIXED]]);
    expect(later.note).toContain("Amber is being fixed, green is fixed, grey stays as it is.");
    expect(later.lead).toBe("4 findings: 1 resolved, 2 being fixed, 1 left as it is.");
    expect(Array.from(later.box.querySelectorAll(".fl-list tbody .fl-rail"), (x) => x.getAttribute("aria-label"))).toEqual(["Resolved", "Ready for retest", "In progress", "Risk accepted"]);
    expect(Array.from(later.box.querySelectorAll(".fl-end"), (x) => x.getAttribute("data-state"))).toEqual(["fixed", "fixing", "fixing", "kept"]);
    expect(Array.from(later.box.querySelectorAll(".fl-stop"), (x) => x.getAttribute("data-state")).filter((x) => x !== "none")).toEqual(["fixed", "fixing", "fixing", "kept"]);
  });

  it("is still open when the retest failed", async () => {
    const { dots, box } = await drawn([{ ...high!, status: "open", retest: { ...passed, result: "failed" } }]);
    expect(dots.map((d) => d.fill)).toEqual([FOUND]);
    expect(words(box.querySelector(".fl-end h4"))).toBe("Not fixed");
  });

  it("holds for a report with no findings, one, and hundreds, in both languages", async () => {
    const none = await drawn([]);
    expect(none.dots).toEqual([]);
    expect(none.box.querySelector(".fl-trail-note, .fl-standing")).toBeNull();
    // Nothing found: the dot of the logo is green, with a tick.
    expect(none.box.querySelector(".fl-trail > circle")!.getAttribute("fill")).toBe(FIXED);

    const one = await drawn([medium!], { language: "nb" });
    expect(one.note).toBe("Prikken viser funnet. Den blir grønn når rettingen er testet.");
    expect(one.lead).toBe("1 funn, åpent.");

    const lots = await drawn(many(400));
    expect(lots.dots.length).toBeGreaterThan(15);
    // No dot covers another, or is cut off.
    for (const [i, d] of lots.dots.entries()) {
      expect(Math.min(d.x, d.y, 2100 - d.x, 2300 - d.y)).toBeGreaterThan(d.r);
      for (const e of lots.dots.slice(i + 1)) expect(Math.hypot(d.x - e.x, d.y - e.y)).toBeGreaterThan(d.r + e.r);
    }
    // Small numbers need more than the colours of the logo give.
    const small = [...lots.dots, ...(await drawn(many(400).map((f) => ({ ...f, status: "risk_accepted" as const })))).dots].filter((d) => d.r < 260);
    for (const d of small) expect(contrast(d.fill!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(lots.note).toContain("There isn’t room for all 400 here.");
    expect(lots.box.querySelectorAll(".fl-list tbody tr")).toHaveLength(10);
    expect(words(lots.box.querySelector(".fl-more"))).toBe("These are the first 10 of 400, the most serious ones. All of them are in the report.");
  }, LONG);

  it("keeps the result off the cover when it's told to", async () => {
    for (const findings of [SAMPLE_REPORT_DATA.findings, []]) {
      const { box, dots, note } = await drawn(findings, {}, { coverFindings: false });
      expect(dots).toEqual([]);
      expect(note).toBeUndefined();
      // Then the logo is as it always is, whether anything was found or not.
      expect(box.querySelector(".fl-trail > circle")!.getAttribute("fill")).toBe(FOUND);
      expect(box.querySelector(".fl-trail > path:nth-of-type(2)")).toBeNull();
    }
  });
});

describe("Stripes, Monogram and Mosaic", () => {
  const passed = { result: "passed" as const, date: "2026-12-01", tester: "Jonas Berg", note: null };
  const words = (el: Element | null) => el?.textContent!.replace(/\s+/g, " ").trim();
  const num = (el: Element, name: string) => Number(el.getAttribute(name));
  const named = (companyName: string) => ({ look: { identity: { companyName } } });
  const cvss = (f: Findings[number], score: number) => ({ ...f, cvss: { ...high!.cvss!, score } });
  /** Light and dark, strong and pale, and those that sit between black and white text. */
  const COLOURS = ["#5b3fd6", "#f5c518", "#17171d", "#b3392a", "#ffffff", "#000000", "#808080", "#767676", "#00ff00", "#8fd3ff", "#e2573b"];
  /** What the styles of a page say a colour is. */
  function variables(id: string, primary: string, settings = {}) {
    const tokens = tokensOf(id) as { colors: object };
    const { css } = themeCodeCss(context({ ...tokens, colors: { ...tokens.colors, primary }, settings }))!;
    return (name: string) => css.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`))![1]!;
  }

  describe.each([["stripes", "--st-text"], ["monogram", "--mg-text"], ["mosaic", "--mo-text"]])("%s", (id, link) => {
    it("prints everything there is about each finding, once", async () => {
      const f = { ...high!, asked: [], affected: Array.from({ length: 9 }, (_, i) => `host-${i}.example`), status: "resolved" as const, retest: { ...passed, note: null } };
      const box = await pagesOf(id, [f]);
      const text = words(box.querySelector('[data-flow-src="body"]'))!;
      for (const said of ["Rated higher by the testers.", high!.cwe!, high!.owasp!, high!.cvss!.vector, "Description", "Impact", "Steps to reproduce", "Evidence", "Recommendation", "References", "Retested", "Jonas Berg"]) expect(text, said).toContain(said);
      expect(text.split("Rated higher by the testers.")).toHaveLength(2);
      // Too many to list beside the facts: a few there, and all of them further down.
      expect(text).toContain("+3");
      expect(text).toContain("host-8.example");
      expect(box.querySelectorAll("h1").length).toBeGreaterThan(3);
    });

    it("holds without a finding, in Norwegian, and with names that are hard to set", async () => {
      const none = await pagesOf(id, [], { meta: { language: "nb" }, settings: { backEmail: "team@example.com" } });
      expect(words(none)).toContain("Spørsmål om rapporten?");
      expect(none.querySelector('a[href="mailto:team@example.com"]')).not.toBeNull();
      for (const name of ["A", "Åsgard Kraft AS", "Statens Arbeidsmarkedskompetanse Midt og Nord", "漢方製薬株式会社", "شركة النور", "🦊 Fox", "  ", "x".repeat(120)]) {
        for (const findings of [[], SAMPLE_REPORT_DATA.findings]) {
          const box = await pagesOf(id, findings, named(name));
          expect(box.innerHTML.match(/NaN|undefined|Infinity| (?:width|height|r|font-size)="-[^"]*"/), name).toBeNull();
        }
      }
    });

    it("has links that can be read, whichever colour the organisation has", () => {
      for (const primary of COLOURS) expect(contrast(variables(id, primary)(link), "#ffffff"), primary).toBeGreaterThanOrEqual(4.5);
    });

    it("tells a screen reader what a drawing says, and nothing about decoration", async () => {
      const box = await pagesOf(id, SAMPLE_REPORT_DATA.findings);
      for (const svg of box.querySelectorAll("svg")) {
        // A drawing without a size or with colours from the stylesheet is empty in a Word file.
        expect(num(svg, "width") * num(svg, "height")).toBeGreaterThan(0);
        if (svg.getAttribute("role") === "img") expect(svg.getAttribute("aria-label")!.trim()).not.toBe("");
        else expect(svg.getAttribute("role")).toBe("presentation");
      }
    });
  });

  it("Stripes: one for each finding, as wide as it is serious, and short when it is fixed", async () => {
    const drawn = async (findings: Findings, settings = {}) => {
      const box = await pagesOf("stripes", findings, { settings });
      const bars = Array.from(box.querySelector(".st-bars")!.querySelectorAll("rect"), (r) => ({ x: num(r, "x"), wide: num(r, "width"), high: num(r, "height"), fill: r.getAttribute("fill") }));
      return { box, bars, note: words(box.querySelector(".st-cover-note")) };
    };
    const all = SAMPLE_REPORT_DATA.findings;
    const first = await drawn(all);
    expect(first.bars.map((b) => b.wide)).toEqual([...first.bars.map((b) => b.wide)].sort((a, b) => b - a));
    expect(new Set(first.bars.map((b) => b.high)).size).toBe(1);
    expect(first.note).toBe("Each stripe is a finding, as wide as it is serious.");
    expect(first.box.querySelector(".st-bars")!.getAttribute("aria-label")).toBe("1 high, 1 medium, 1 low, 1 informational");

    const later = await drawn([{ ...all[0]!, status: "resolved" }, { ...all[1]!, retest: passed }, all[2]!, { ...all[3]!, status: "false_positive" }]);
    expect(later.bars).toHaveLength(3);
    expect(later.bars[0]!.high).toBe(later.bars[1]!.high);
    expect(later.bars[0]!.high).toBeLessThan(later.bars[2]!.high / 2);
    expect(later.note).toContain("The short ones are fixed.");

    // They stay on the page, apart from each other and wide enough to print.
    const lots = await drawn(many(400));
    expect(lots.bars).toHaveLength(80);
    for (const [i, b] of lots.bars.entries()) {
      expect(b.wide).toBeGreaterThan(3);
      if (i) expect(b.x - lots.bars[i - 1]!.x - lots.bars[i - 1]!.wide).toBeGreaterThan(3);
      expect(b.x + b.wide).toBeLessThanOrEqual(2101);
    }
    expect(lots.note).toContain("These are the 80 most serious of 400.");
    expect(words(lots.box.querySelector(".st-more"))).toBe("These are the 8 most serious of 400. All of them are in the report.");

    // One as wide as the page: short when nothing was found, whole when the cover shouldn't say.
    const none = await drawn([]);
    const quiet = await drawn(all, { coverFindings: false });
    expect([none.bars.length, quiet.bars.length]).toEqual([1, 1]);
    expect(none.bars[0]!.high).toBeLessThan(quiet.bars[0]!.high / 2);
    expect(none.note).toBe("Nothing was found.");
    expect(quiet.note).toBeUndefined();
  }, LONG);

  it("Monogram: the first letter of the name, whole and as large as the page", async () => {
    const letter = async (companyName: string, settings = {}) => {
      const text = (await pagesOf("monogram", [], { ...named(companyName), settings })).querySelector(".mg-letter text")!;
      return { says: text.textContent!.trim(), size: num(text, "font-size") };
    };
    const n = await letter("nordlys Energi");
    expect(n.says).toBe("N");
    expect(n.size).toBeGreaterThan(297);
    // The ring of an Å is part of it, and has to fit on the page. An accent written on its own stays with its letter.
    expect(await letter("Åsgard")).toEqual({ says: "Å", size: (await letter("Énergie")).size });
    expect((await letter("E\u0301nergie")).says).toBe("E\u0301".normalize("NFD"));
    expect((await letter("Åsgard")).size).toBeLessThan(n.size);
    expect((await letter("漢方製薬")).says).toBe("漢");
    expect((await letter("Nordlys", { letter: " NE " })).says).toBe("NE");
    expect((await letter("Nordlys", { letter: "NORDLYS" })).says).toBe("NOR");
    expect((await letter("   ")).says).toBe("");
  });

  it("Monogram: what stands on a large letter can be read, whichever colour it is", async () => {
    const tokens = tokensOf("monogram") as { colors: object };
    const levels = (["critical", "high", "medium", "low", "info"] as const).map((severity, i) => ({ ...high!, severity, id: `f${i}`, number: i + 1, ref: `F-${i + 1}` }));
    for (const colouring of ["brand", "severity"]) {
      for (const primary of COLOURS) {
        const box = await pagesOf("monogram", levels, { look: { colors: { ...tokens.colors, primary } }, settings: { colouring } });
        const v = variables("monogram", primary, { colouring });
        const cover = box.querySelector(".mg-letter")!;
        for (const on of [cover.querySelector("rect")!, cover.querySelector("text")!]) expect(contrast(v("--mg-ink"), on.getAttribute("fill")!), primary).toBeGreaterThanOrEqual(4.5);
        const cards = box.querySelectorAll(".mg-card");
        expect(cards).toHaveLength(5);
        for (const c of cards) {
          const [initial, score, word] = c.querySelectorAll("text");
          for (const on of [c.querySelector("rect")!, initial!]) for (const text of [score!, word!]) expect(contrast(text.getAttribute("fill")!, on.getAttribute("fill")!), `${primary} ${word!.textContent}`).toBeGreaterThanOrEqual(4.5);
        }
        for (const s of levels) expect(contrast(v(`--d-sev-${s.severity}`), v(`--d-sev-${s.severity}-on`)), `${primary} ${s.severity}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }, LONG);

  describe("Mosaic", () => {
    async function drawn(findings: Findings, companyName = "Nordlys Energi", settings = {}, page = {}) {
      const box = await pagesOf("mosaic", findings, { look: { identity: { companyName }, page }, settings });
      const svg = box.querySelector(".mo-mosaic")!;
      const [, , wide, high] = svg.getAttribute("viewBox")!.split(" ").map(Number) as [number, number, number, number];
      const letters = Array.from(svg.querySelectorAll('text[font-weight="800"]'), (t) => ({ says: t.textContent!.trim(), x: num(t, "x"), y: num(t, "y") }));
      const dots = Array.from(svg.querySelectorAll("circle"), (c) => ({ x: num(c, "cx"), y: num(c, "cy"), r: num(c, "r"), ring: c.getAttribute("fill") === "none" }));
      const rows = [...new Set(letters.map((l) => l.y))].sort((a, b) => a - b).map((y) => letters.filter((l) => l.y === y).sort((a, b) => a.x - b.x).map((l) => l.says).join(""));
      return { box, svg, wide, high, letters, dots, rows, note: words(box.querySelector(".mo-cover-foot p")) };
    }

    it("writes the name in squares and a dot for each finding after it, a ring when it is fixed", async () => {
      const all = SAMPLE_REPORT_DATA.findings;
      const { rows, dots, letters, note } = await drawn([all[0]!, { ...all[1]!, status: "resolved" }, ...all.slice(2)]);
      expect(rows).toEqual(["NORDLYS", "ENERGI"]);
      expect(dots.map((d) => d.ring)).toEqual([false, true, false, false]);
      expect(dots[0]!.r).toBeGreaterThan(dots[2]!.r);
      expect(dots[2]!.r).toBeGreaterThan(dots[3]!.r);
      // The first dot is in the square after the last letter.
      const last = letters.at(-1)!;
      expect(dots[0]!.x - last.x).toBeCloseTo(300, 0);
      expect(note).toBe("Each dot is a finding, as large as it is serious. A ring is one that is fixed.");
      expect((await drawn(all, "Nordlys Energi", { coverFindings: false })).dots).toHaveLength(0);
      expect((await drawn(all, "Nordlys Energi", { word: "NE" })).rows).toEqual(["NE"]);
    });

    it("breaks a long word in two only where that gives larger squares, and Arabic runs from the right", async () => {
      expect((await drawn([high!], "Mossgate")).rows).toEqual(["MOSS", "GATE"]);
      expect((await drawn([high!], "Mossgate", { halves: false })).rows).toEqual(["MOSSGATE"]);
      expect((await drawn(many(60), "Mossgate")).rows).toEqual(["MOSSGATE"]);
      const { letters, dots } = await drawn([high!], "نور");
      expect(letters.map((l) => l.x)).toEqual([...letters.map((l) => l.x)].sort((a, b) => b - a));
      expect(dots[0]!.x).toBeLessThan(letters.at(-1)!.x);
    });

    it("has every dot in a square of its own on the page, and says how many there wasn't room for", async () => {
      for (const [n, page, name] of [[60, {}, "Nordlys Energi"], [130, {}, "Kelpie"], [400, {}, "Åsgard Kraft"], [60, { size: "Letter", orientation: "landscape" }, "Nordlys Energi"], [90, { size: "A5" }, "Quay"]] as const) {
        const { dots, letters, svg, wide, high } = await drawn(many(n).map((f, i) => cvss(f, [9.9, 6.9, 3.9, 0.1][i % 4]!)), name, {}, page);
        const left = Number(svg.querySelector('text[font-weight="600"]')?.textContent!.replace("+", "") ?? 0);
        expect(dots.length + left).toBe(n);
        const places = [...dots, ...letters];
        expect(new Set(places.map((p) => `${Math.round(p.x)},${Math.floor(p.y / (wide / 40))}`)).size, `${n}`).toBeGreaterThan(places.length * 0.98);
        for (const d of dots) {
          expect(Math.min(d.x, d.y, wide - d.x, high - d.y)).toBeGreaterThan(d.r);
          // Half a millimetre at the least, or it is lost in print.
          expect(d.r).toBeGreaterThan(5);
        }
      }
    }, LONG);

    it("shows which finding each dot is, with a link, and severities without any", async () => {
      const { box } = await drawn(many(60));
      const table = box.querySelector(".mo-overview table")!;
      expect(table.querySelectorAll("td a[href]")).toHaveLength(60);
      expect(Array.from(table.querySelectorAll("th strong"), (x) => x.textContent)).toEqual(["0", "15", "15", "15", "15"]);
      expect(Array.from(table.querySelectorAll("th span"), (x) => x.textContent)).toEqual(["Critical", "High", "Medium", "Low", "Informational"]);
      expect((await drawn([])).box.querySelector(".mo-overview")).toBeNull();
    });

    it("has dots that stand out from the dark squares, whichever colour they are", () => {
      for (const primary of COLOURS) {
        const v = variables("mosaic", primary);
        expect(contrast("#ffffff", v("--mo")), primary).toBeGreaterThanOrEqual(7);
        expect(contrast(v("--mo-dot"), v("--mo")), primary).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
});
