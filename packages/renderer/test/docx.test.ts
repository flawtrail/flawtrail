import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it } from "vitest";
import { BUILTIN_CATALOGUE, COVER_LAYOUTS, SAMPLE_DOCUMENT, SAMPLE_META, SAMPLE_REPORT_DATA, STANDARD_THEME_CODE, build, defaultMeta, parseThemeTokens, type DocNode, type ReportData } from "@flawtrail/core";
import { openZip } from "@flawtrail/core/unzip";
import { STARTER_EXAMPLES, type CustomComponentSource } from "../src/custom";
import { DRAWN } from "../src/docx/components";
import { wordFile, type Picture, type PrintedReport, type WordOptions } from "../src/docx";
import { BUILT_IN, codeOf, tokensOf } from "./built-in";

loadTexts();

const { doc, p, h, cmp } = build;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const picture: Picture = { type: "png", data: PNG, width: 1200, height: 700 };

const report = (content: DocNode | null, more: Partial<PrintedReport> & { look?: object } = {}): PrintedReport => ({
  content,
  data: SAMPLE_REPORT_DATA,
  components: [],
  fields: [],
  versions: [],
  ...more,
  meta: defaultMeta({ ...SAMPLE_META, ...more.meta }),
  tokens: more.tokens ?? parseThemeTokens(more.look ?? {}),
});

/** The parts of the file as text, each checked to be XML that a strict reader takes. */
async function parts(r: PrintedReport, o: Partial<WordOptions> = {}) {
  const file = await wordFile(r, { pictures: async () => new Map(), ...o });
  const out: Record<string, string> = {};
  for (const e of await openZip(new Blob([new Uint8Array(file)]), "report.docx")) {
    const data = await e.read();
    if (!/\.(xml|rels)$/.test(e.path)) out[e.path] = "";
    else wellFormed((out[e.path] = Buffer.from(data).toString("utf8")), e.path);
  }
  return out;
}

function wellFormed(xml: string, path: string) {
  // eslint-disable-next-line no-control-regex
  expect(xml, path).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);
  expect(xml, path).not.toMatch(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i);
  const open: string[] = [];
  for (const [, close, name, self] of xml.matchAll(/<(\/?)([\w:]+)(?:\s+[\w:]+="[^"<]*")*\s*(\/?)>/g)) {
    if (close) expect(open.pop(), path).toBe(name);
    else if (!self) open.push(name!);
  }
  expect(open, path).toEqual([]);
  expect(xml.replace(/<\?xml[^>]*\?>|<\/?[\w:]+(?:\s+[\w:]+="[^"<]*")*\s*\/?>/g, ""), path).not.toMatch(/[<>]/);
}

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** What somebody reads, a line for each paragraph. */
const words = (xml: string) =>
  xml
    .split("</w:p>")
    .map((x) => decode([...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br)\/>/g)].map((m) => m[1] ?? " ").join("")))
    .filter(Boolean)
    .join("\n");
const fields = (xml: string) => [...xml.matchAll(/<w:instrText[^>]*>([^<]*)<|w:instr="([^"]*)"/g)].map((m) => decode(m[1] ?? m[2]!).trim()).filter(Boolean);
/** Everything a file points to outside itself. */
const outside = (all: Record<string, string>) => Object.values(all).flatMap((x) => [...x.matchAll(/<Relationship [^>]*TargetMode="External"[^>]*>/g)].map((m) => decode(m[0])));

describe("a Word file of the example report", () => {
  it.each(BUILT_IN.map((t) => t.id))("holds the whole report in the %s theme", async (id) => {
    const all = await parts(report(SAMPLE_DOCUMENT, { look: tokensOf(id) }));
    const text = words(all["word/document.xml"]!);
    for (const f of SAMPLE_REPORT_DATA.findings) expect(text).toContain(f.title);
    for (const s of ["Executive summary", "any signed-in customer can download every other customer's invoices", "CWE-639", "https://minside.example.com/api/v3", "GET /api/v3/invoices/88123412/pdf HTTP/1.1", "Set SameSite=Lax on the session cookie.", "7 days", "Rated higher by the testers. CVSS alone gives Medium."]) expect(text).toContain(s);
  });

  it("shades what is still to be written in a draft, and only there", async () => {
    const content = doc(p("Runs [TODO: which version] of it"), { type: "figure", attrs: { assetId: "a", caption: "The page, TBD" } });
    const shaded = (xml: string) => [...xml.matchAll(/<w:shd [^>]*w:fill="F8D9A2"[^>]*><\/w:rPr><w:t[^>]*>([^<]*)/gi)].map((m) => m[1]);
    const pictures = async () => new Map([["a", picture]]);
    const draft = (await parts(report(content, { todoWords: ["TODO", "TBD"] }), { pictures }))["word/document.xml"]!;
    expect(shaded(draft)).toEqual(["[TODO: which version]", "TBD"]);
    const delivered = (await parts(report(content), { pictures }))["word/document.xml"]!;
    expect(shaded(delivered)).toEqual([]);
    expect(words(delivered)).toContain("Runs [TODO: which version] of it");
  });

  it("has headings, contents, lists and tables Word knows as such", async () => {
    const all = await parts(report(SAMPLE_DOCUMENT));
    const xml = all["word/document.xml"]!;
    expect(xml.match(/<w:pStyle w:val="Heading1"\/>/g)).toHaveLength(6);
    expect(xml.match(/<w:pStyle w:val="Heading2"\/>/g)).toHaveLength(5);
    expect(fields(xml)).toContain('TOC \\h \\o "1-2"');
    // The contents are filled in, with page numbers.
    const contents = xml.slice(xml.indexOf("<w:sdtContent>"), xml.indexOf("</w:sdtContent>"));
    expect(words(contents)).toMatch(/Executive summary\s*\d+\n/);
    expect(words(contents)).toMatch(/F-04 Detailed version banner in error pages\s*\d+/);
    expect(xml).toContain("<w:tblHeader/>");
    expect(xml).toMatch(/<w:pStyle w:val="ListParagraph"\/>[^]*?<w:numPr>/);
    const styles = all["word/styles.xml"]!;
    for (const id of ["Heading1", "Heading4", "Title", "Quote", "Code", "Caption", "TOC1", "Hyperlink", "ReportTable"]) expect(styles).toContain(`w:styleId="${id}"`);
  });

  it("keeps the facts of a finding on one page with its heading", async () => {
    const xml = (await parts(report(SAMPLE_DOCUMENT)))["word/document.xml"]!;
    const facts = xml.split("<w:tbl>").find((t) => t.includes("CVSS:3.1/AV:N"))!.split("</w:tbl>")[0]!;
    const kept = facts.split("</w:tr>").slice(0, -1).map((row) => row.includes("<w:keepNext/>"));
    expect(kept.length).toBeGreaterThan(4);
    expect(kept).toEqual(kept.map((_, i) => i < kept.length - 1));
  });

  it("says Internal, Confidential, Draft and DRAFT in the language of the report, until the theme has words of its own", async () => {
    const info = doc(p("Text"), cmp("doc-info", {}));
    const said = async (label: string, look = {}, meta: Partial<PrintedReport["meta"]> = {}) => {
      const all = await parts(report(info, { look, meta: { ...SAMPLE_META, language: "nb", label, ...meta } as PrintedReport["meta"] }));
      return Object.entries(all).filter(([k]) => /(document|header\d*|footer\d*)\.xml$/.test(k)).map(([, v]) => `${words(v)}\n${[...v.matchAll(/string="([^"]*)"/g)].map((m) => m[1]).join("\n")}`).join("\n");
    };
    const draft = await said("strictly-confidential", {}, { status: "draft" });
    for (const s of ["Strengt konfidensielt", "Utkast", "UTKAST"]) expect(draft).toContain(s);
    expect(draft).not.toMatch(/confidential|draft/i);
    expect(await said("internal", {}, { status: "final" })).toMatch(/Intern\b[^]*Endelig/);
    const own = { labels: [{ key: "confidential", name: "TLP:AMBER" }], watermark: { text: "Not finished" } };
    const theirs = await said("confidential", own, { status: "draft" });
    expect(theirs).toContain("TLP:AMBER");
    expect(theirs).toContain("Not finished");
    expect(theirs).not.toMatch(/Konfidensielt|UTKAST/);
    // A key that every object has is no classification of ours.
    expect(await said("constructor", { labels: [{ key: "constructor", name: "Confidential" }] })).toContain("Confidential");
  });

  it("carries the theme, the classification and the page numbers", async () => {
    const look = { colors: { heading: "#123456" }, fonts: { heading: "Inter" }, typography: { h1: { size: 23 } }, page: { size: "Letter" }, identity: { companyName: "Nordlys & Co" } };
    const all = await parts(report(SAMPLE_DOCUMENT, { look }));
    const h1 = /<w:style [^>]*w:styleId="Heading1".*?<\/w:style>/.exec(all["word/styles.xml"]!)![0];
    expect(h1).toContain('<w:color w:val="123456"/>');
    expect(h1).toContain('w:ascii="Inter"');
    expect(h1).toContain('<w:sz w:val="46"/>');
    expect(all["word/fontTable.xml"]).toContain('<w:altName w:val="Arial"/>');
    expect(all["word/document.xml"]).toMatch(/<w:pgSz w:w="122\d\d" w:h="158\d\d"/);
    const footers = Object.entries(all).filter(([k]) => /footer\d/.test(k)).map(([, v]) => v).join("");
    expect(words(footers)).toContain("Confidential");
    expect(fields(footers)).toEqual(expect.arrayContaining(["PAGE", "NUMPAGES"]));
    // Fonts are named, never put in the file.
    expect(Object.keys(all).filter((k) => /fonts?\//.test(k))).toEqual([]);
  });

  it("says who made it and for what, and nothing else", async () => {
    const all = await parts(report(SAMPLE_DOCUMENT, { look: { identity: { companyName: "Nordlys & Co" } } }));
    const core = all["docProps/core.xml"]!;
    expect(core).toContain("<dc:title>Customer portal</dc:title>");
    expect(core).toContain("<dc:subject>Web application penetration test</dc:subject>");
    expect(core).toContain("<dc:creator>Nordlys &amp; Co</dc:creator>");
    expect(core).not.toMatch(/docx|Un-named/i);
    expect(all["docProps/app.xml"]).toMatch(/<Properties [^>]*><Company>Nordlys &#38; Co<\/Company><\/Properties>/);
    expect(Object.keys(all).filter((k) => /custom|comments|people/i.test(k) && all[k]!.length > 400)).toEqual([]);
  });

  it("is marked as a draft like the PDF, and only then", async () => {
    const heads = async (status: "draft" | "final") => Object.entries(await parts(report(SAMPLE_DOCUMENT, { meta: { ...defaultMeta({}), status } }))).filter(([k]) => /header\d/.test(k)).map(([, v]) => v).join("");
    expect(await heads("draft")).toMatch(/string="Draft"|string="DRAFT"/);
    expect(await heads("final")).not.toMatch(/draft/i);
  });

  it("is in the report's language", async () => {
    const all = await parts(report(SAMPLE_DOCUMENT, { meta: { ...defaultMeta({}), language: "nb" } }));
    expect(all["word/styles.xml"]).toContain('<w:lang w:val="nb-NO"');
    expect(words(all["word/document.xml"]!)).toContain("Innhold");
    expect(words(all["word/document.xml"]!)).toContain("Anbefaling");
  });

  it("gives a long title on a theme's own cover less air, so that the cover stays one page", async () => {
    const air = async (title: string) => {
      const all = await parts(report(SAMPLE_DOCUMENT, { look: tokensOf("monogram"), meta: { ...SAMPLE_META, title } as never }));
      return Number(/<w:pStyle w:val="Title"\/>.*?w:before="(\d+)"/s.exec(all["word/document.xml"]!)![1]);
    };
    const [short, long, longest] = [await air("Webshop"), await air("Smart meter backend and mobile app"), await air("The smart meter backend, ".repeat(9))];
    expect(short).toBeGreaterThan(long);
    expect(long).toBeGreaterThan(longest);
    expect(longest).toBeGreaterThan(500);
  });

  it("writes a title with a long word in smaller letters, as on the pages", async () => {
    const LONG = "Personopplysningsbehandlingssystem";
    const size = async (title: string, look = {}) => Number(/w:styleId="Title".*?<w:sz w:val="(\d+)"/s.exec((await parts(report(SAMPLE_DOCUMENT, { look, meta: { ...SAMPLE_META, title } as never })))["word/styles.xml"]!)![1]) / 2;
    expect(await size("The customer platform and everything that belongs to it")).toBe(34);
    expect(await size("web-app-backend-and-mobile-app")).toBe(34);
    const wide = await size(`The ${LONG} of Kelpie Pay`);
    expect(wide).toBeLessThan(25);
    expect(wide).toBeGreaterThan(18);
    // Beside the coloured part there is less room, and every letter of a monospaced font is a wide one.
    expect(await size(LONG, { cover: { layout: "split" } })).toBeLessThan(wide * 0.7);
    expect(await size("Utilitarian-illicitilliberalities", { fonts: { heading: "JetBrains Mono" } })).toBeLessThan(await size("Utilitarian-illicitilliberalities"));
    expect(await size("x".repeat(300))).toBe(12);
  });

  it.each(COVER_LAYOUTS)("has the %s cover on one page", async (layout) => {
    const look = { cover: { layout, image: { assetId: "photo" }, footerText: "Not public" }, identity: { companyName: "Acme", logo: { assetId: "logo" } } };
    const all = await parts(report(SAMPLE_DOCUMENT, { look }), { pictures: async (s) => new Map(s.map((x) => [x, picture])) });
    const cover = all["word/document.xml"]!.split("<w:sectPr>")[0]!;
    for (const s of ["Customer portal", "Web application penetration test", "PT-26-011", "Confidential", "Not public"]) expect(words(cover)).toContain(s);
    expect(cover).toContain('<w:pStyle w:val="Title"/>');
  });
});

describe("components", () => {
  it("draws every built-in one", () => {
    expect([...DRAWN].sort()).toEqual(BUILTIN_CATALOGUE.map((d) => d.name).sort());
  });

  const id = { finding: "s1", "attack-path": "a1" } as Record<string, string>;
  const data: ReportData = { ...SAMPLE_REPORT_DATA, findings: SAMPLE_REPORT_DATA.findings.map((f, i) => (i ? f : { ...f, status: "resolved", retest: { result: "passed", date: "2026-12-01", tester: "Ada", note: doc(p("Checked again")) } })) };
  const versions = [{ number: 1, name: "1.0", date: "2026-11-20", author: "Kari", kind: "delivery", note: "First version" }];
  const says: Record<string, string | string[]> = {
    "severity-summary": ["Critical", "Total"],
    "findings-table": ["F-01", "Password reset tokens never expire", "6.8"],
    "finding-details": "F-04",
    finding: ["CVSS:3.1/AV:N", "Checked again", "Bearer eyJhbGciOi…", "https://owasp.org/Top10/A01_2021-Broken_Access_Control/"],
    "attack-paths": "From a forwarded email",
    "attack-path": ["Sign in with a reset link", "Names, addresses and payment history of all 312 000 customers"],
    "scope-table": ["*.payments.example.com", "Out of scope"],
    "activity-log": ["Burp Repeater", "from 203.0.113.24", "Times are in UTC."],
    "severity-scale": ["9.0–10.0", "180 days"],
    chart: ["Findings by test"],
    "revision-history": "First version",
    "doc-info": "PT-26-011",
  };
  it.each(BUILTIN_CATALOGUE.map((d) => d.name))("%s has something to say", async (name) => {
    const inline = BUILTIN_CATALOGUE.find((d) => d.name === name)!.inline;
    const props = name === "field" ? { field: "x", fallback: "Nothing" } : id[name] ? { id: id[name] } : {};
    const node: DocNode = inline ? { type: "paragraph", content: [{ type: "componentInline", attrs: { name, props } }] } : cmp(name, props);
    const all = await parts(report(doc(p("Before"), node), { data, versions, look: { cover: { enabled: false }, toc: { enabled: false } } }));
    const text = words(all["word/document.xml"]!).replace("Before", "").trim();
    expect(text.length, name).toBeGreaterThan(2);
    for (const s of [says[name] ?? []].flat()) expect(text).toContain(s);
  });

  it("makes charts Word can open and change", async () => {
    const chart = (type: string) => cmp("chart", { type, title: `As a ${type}`, rows: [{ label: "A & B", value: 3, value2: 5 }, { label: "C", value: "4,5" }, { label: "D", value: -2, value2: 1 }] });
    const all = await parts(report(doc(...["column", "line", "bar", "donut", "gauge"].map(chart), cmp("chart", { rows: [] }))));
    const charts = Object.keys(all).filter((k) => /^word\/charts\/chart\d+\.xml$/.test(k));
    expect(charts).toHaveLength(5);
    expect(all[charts[0]!]).toContain("A &amp; B");
    // A gauge is half a ring: 3 of 100, the rest of it, and as much again that can't be seen.
    const gauge = Object.values(all).find((x) => x.includes("<c:firstSliceAng val=\"270\"/>"))!;
    expect([...gauge.matchAll(/<c:val>.*?<\/c:val>/gs)].flatMap((m) => [...m[0].matchAll(/<c:v>([\d.]+)<\/c:v>/g)].map((v) => Number(v[1])))).toEqual([0.03, 0.97, 1]);
  });

  const custom = (name: string, template: string, extra: Partial<CustomComponentSource> = {}): CustomComponentSource => ({ name, label: name, description: "", icon: "box", inline: false, args: [], template, css: ".x { color: red }", version: 1, ...extra }) as CustomComponentSource;
  it("keeps all the text of an organisation's own components", async () => {
    const template = `<section><h3>{{ report.engagement.title }}</h3><div v-for="f in report.findings"><b>{{ f.ref }}</b> {{ f.title }}</div>
      <table><tr><th>Host</th><th>Port</th></tr><tr><td colspan="2">web-01</td></tr></table>
      <ul><li>One<ul><li>Two</li></ul></li></ul><dl><dt>Owner</dt><dd>Kari</dd></dl>
      <svg viewBox="0 0 800 400" aria-label="Two boxes"><rect width="10" height="10" /></svg><severity-summary /><p style="display: none">Hidden</p></section>`;
    const asked: string[] = [];
    const all = await parts(report(doc(cmp("own", {})), { components: [custom("own", template)] }), { pictures: async (s) => (asked.push(...s), new Map(s.map((x) => [x, picture]))) });
    const text = words(all["word/document.xml"]!);
    for (const s of ["F-02 Password reset tokens never expire", "Host", "web-01", "One", "Two", "Owner", "Kari", "Critical"]) expect(text).toContain(s);
    expect(text).not.toContain("Hidden");
    expect(asked.map(decodeURIComponent)).toEqual([expect.stringMatching(/^data:image\/svg\+xml,<svg [^>]*width="800"/)]);
    expect(all["word/document.xml"]).toContain('descr="Two boxes"');
  });

  it("gives a table's columns the widths its template asks for", async () => {
    const grid = async (cols: string) => {
      const template = `<table><colgroup>${cols}</colgroup><tbody><tr><td>1</td><td>Long title</td></tr></tbody></table>`;
      const all = await parts(report(doc(cmp("own", {})), { components: [custom("own", template)] }));
      const grids = all["word/document.xml"]!.split("Long title")[0]!.split("<w:tblGrid>");
      const [a, b] = [...grids.at(-1)!.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
      return a! / (a! + b!);
    };
    expect(await grid('<col style="width: 10%" /><col style="width: 90%" />')).toBeCloseTo(0.1, 2);
    // One without a width: they share the table, as before.
    expect(await grid('<col style="width: 10%" /><col />')).toBeCloseTo(0.5, 2);
  });

  it("has something for every example component", async () => {
    for (const s of STARTER_EXAMPLES.filter((x) => !x.inline)) {
      const all = await parts(report(doc(cmp("own", {})), { components: [custom("own", s.template, { args: s.args as never, css: s.css })], look: { cover: { enabled: false } } }));
      expect(words(all["word/document.xml"]!).length, s.id).toBeGreaterThan(10);
    }
  });

  it("follows a theme with a layout of its own", async () => {
    const all = await parts(report(SAMPLE_DOCUMENT, { look: { identity: { companyName: "Nordlys" }, code: codeOf("assurance") } }));
    const text = words(all["word/document.xml"]!);
    expect(text).toContain("Questions about this report");
    expect(text).toContain("Look the invoice up through the signed-in customer");
    expect(fields(all["word/document.xml"]!)[0]).toMatch(/^TOC/);
    const bars = Object.entries(all).filter(([k]) => /(header|footer)\d/.test(k)).map(([, v]) => v).join("");
    expect(words(bars)).toContain("Nordlys");
    expect(fields(bars)).toContain("PAGE");
  });
});

describe("a theme with a layout of its own", () => {
  it.each([["the standard layout", STANDARD_THEME_CODE], ...BUILT_IN.filter((t) => t.tokens.code).map((t) => [t.name, codeOf(t.id)] as const)] as const)("says in %s where a severity isn't the one CVSS gives", async (_, code) => {
    const all = await parts(report(SAMPLE_DOCUMENT, { look: { code } }));
    expect(words(all["word/document.xml"]!).split("Rated higher by the testers. CVSS alone gives Medium.")).toHaveLength(2);
  });

  it("writes the title in white only where there is a colour behind it", async () => {
    const title = async (code: unknown) => /w:styleId="Title".*?<\/w:style>/s.exec((await parts(report(SAMPLE_DOCUMENT, { look: { code, cover: { layout: "fullBleed" } } })))["word/styles.xml"]!)![0];
    expect(await title(undefined)).toContain('w:color w:val="FFFFFF"');
    expect(await title(STANDARD_THEME_CODE)).toContain('w:color w:val="FFFFFF"');
    for (const t of BUILT_IN.filter((t) => t.tokens.code)) expect(await title(codeOf(t.id)), t.id).not.toContain('w:val="FFFFFF"');
  });
});

describe("text", () => {
  const body = async (...nodes: DocNode[]) => (await parts(report(doc(...nodes), { look: { cover: { enabled: false }, toc: { enabled: false } } })))["word/document.xml"]!;
  const text = (s: string, ...marks: { type: string; attrs?: Record<string, unknown> }[]): DocNode => ({ type: "text", text: s, marks });
  const list = (type: string, ...items: DocNode[][]): DocNode => ({ type, content: items.map((content) => ({ type: "listItem", content })) });

  it("goes over with its formatting", async () => {
    const xml = await body(p(text("a", { type: "bold" }), text("b", { type: "italic" }), text("c", { type: "code" }), text("d", { type: "link", attrs: { href: "https://example.com/?a=1&b=2" } })));
    expect(xml).toMatch(/<w:b\/>.*?>a</);
    expect(xml).toMatch(/<w:i\/>.*?>b</);
    expect(xml).toMatch(/InlineCode.*?>c</);
    expect(xml).toMatch(/<w:hyperlink .*?>d</);
  });

  it("numbers lists again for each list, from where they start", async () => {
    const all = await parts(report(doc({ ...list("orderedList", [p("four")]), attrs: { start: 4 } }, list("orderedList", [p("one"), list("orderedList", [p("inside")])]))));
    const used = [...all["word/document.xml"]!.matchAll(/<w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/>/g)].map((m) => m.slice(1));
    expect(used.map(([level]) => level)).toEqual(["0", "0", "1"]);
    expect(new Set(used.map(([, id]) => id)).size).toBe(3);
    expect(all["word/numbering.xml"]).toContain('<w:start w:val="4"/>');
  });

  it("makes a grid of any table, however its cells are merged", async () => {
    const cell = (s: string, attrs = {}, type = "tableCell"): DocNode => ({ type, attrs, content: [p(s)] });
    const xml = await body({
      type: "table",
      content: [
        { type: "tableRow", content: [cell("Host", {}, "tableHeader"), cell("Ports", { colspan: 2 }, "tableHeader")] },
        { type: "tableRow", content: [cell("a", { rowspan: 900 }), cell("1"), cell("2")] },
        { type: "tableRow", content: [cell("3", { colspan: 5000 }), cell("far")] },
        { type: "tableRow", content: [] },
        { type: "tableRow", content: [cell("4")] },
      ],
    });
    const rows = xml.split("<w:tr>").slice(1).map((r) => [...r.matchAll(/<w:tcPr>.*?<\/w:tcPr>/g)].reduce((n, c) => n + Number(/<w:gridSpan w:val="(\d+)"/.exec(c[0])?.[1] ?? 1), 0));
    expect(rows).toHaveLength(4);
    expect(new Set(rows).size).toBe(1);
    expect(rows[0]).toBeLessThanOrEqual(63);
    expect(xml.match(/<w:tblHeader\/>/g)).toHaveLength(1);
  });

  it("keeps the text of a table with more columns than Word has", async () => {
    const xml = await body({ type: "table", content: [{ type: "tableRow", content: Array.from({ length: 80 }, (_, i): DocNode => ({ type: "tableCell", content: [p(`c${i}`)] })) }] });
    expect(xml.match(/<w:gridCol /g)).toHaveLength(63);
    expect(words(xml)).toContain("c79");
  });

  it("shows pictures with their description and caption, and says what is missing", async () => {
    const figure = (assetId: string, caption: string): DocNode => ({ type: "figure", attrs: { assetId, alt: `${caption} in words`, caption } });
    const asked: string[] = [];
    const all = await parts(report(doc(figure("here", "First"), figure("gone", "Second"))), {
      assetUrl: (x) => `/api/assets/${x}?pt=1`,
      pictures: async (s) => (asked.push(...s), new Map([["/api/assets/here?pt=1", picture]])),
    });
    const xml = all["word/document.xml"]!;
    expect(asked).toEqual(["/api/assets/here?pt=1", "/api/assets/gone?pt=1"]);
    expect(xml).toContain('descr="First in words"');
    expect(words(xml)).toContain("[Second in words]");
    expect(fields(xml).filter((f) => f.startsWith("SEQ Figure"))).toHaveLength(2);
    expect(Object.keys(all).filter((k) => k.startsWith("word/media/"))).toHaveLength(1);
  });

  it("starts a page where a page break is, without an empty one before a heading", async () => {
    const xml = await body(p("One"), { type: "pageBreak" }, h(1, "Two"), { type: "pageBreak" });
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
  });

  it("makes something of an empty report", async () => {
    expect(words(await body())).toBe("");
    expect(Object.keys(await parts(report(null)))).toContain("word/document.xml");
  });
});

describe("a report written by somebody who means harm", () => {
  const CONTROL = "bell\u0007 null\u0000 escape\u001b half\ud800 last\uffff";
  const FIELD = '{ INCLUDEPICTURE "http://evil.example/x.png" \\d } =cmd|\'/C calc\'!A0 { DDEAUTO c:\\\\windows\\\\cmd.exe "/k calc" }';
  const XML = '</w:t></w:r><w:r><w:instrText>DDE cmd</w:instrText></w:r><!DOCTYPE x [<!ENTITY y SYSTEM "file:///etc/passwd">]>&y;]]>';
  const BAD = [CONTROL, FIELD, XML];
  const nasty = BAD.join(" ");
  const f = SAMPLE_REPORT_DATA.findings[0]!;
  const everywhere = (look: object = {}): PrintedReport =>
    report(
      doc(
        h(1, nasty),
        p(nasty),
        { type: "codeBlock", attrs: { language: nasty }, content: [{ type: "text", text: nasty }] },
        { type: "figure", attrs: { assetId: "a", alt: nasty, caption: nasty } },
        cmp("chart", { type: "column", title: nasty, unit: '"x', rows: [{ label: nasty, value: 1 }] }),
        cmp("quote", { text: nasty, attribution: nasty }),
        cmp("finding", { id: f.id }),
        cmp(nasty, {}),
      ),
      {
        meta: defaultMeta({ title: nasty, subtitle: nasty, author: nasty.slice(0, 200), reference: nasty.slice(0, 80), versionLabel: CONTROL.slice(0, 40), language: "en" }),
        data: { ...SAMPLE_REPORT_DATA, findings: [{ ...f, title: nasty, system: nasty, affected: [nasty], references: ["javascript:alert(1)", nasty], evidence: [{ id: "e", kind: "http", caption: nasty, assetId: null, request: nasty, response: nasty, body: "" }] }] },
        look: { identity: { companyName: nasty.slice(0, 100) }, header: { left: nasty.slice(0, 100) }, ...look },
      },
    );

  it("keeps the lines of plain text as evidence, and doesn't set it as code", async () => {
    const f = SAMPLE_REPORT_DATA.findings![0]!;
    const evidence = [{ id: "e", kind: "note" as const, caption: "What support said", assetId: null, request: "", response: "", body: "The refund had left.\nNobody was told.\n\nWe stopped there." }];
    const xml = (await parts(report(doc(cmp("finding", { id: f.id })), { data: { ...SAMPLE_REPORT_DATA, findings: [{ ...f, evidence }] } })))["word/document.xml"]!;
    expect(words(xml)).toContain("The refund had left. Nobody was told.\nWe stopped there.");
    const at = xml.split("</w:p>").find((x) => x.includes("Nobody was told."))!;
    expect(at).toContain("<w:br/>");
    expect(at).not.toMatch(/w:pStyle w:val="[^"]*[Cc]ode/);
  });

  it.each([{}, { code: codeOf("assurance") }])("stays text, everywhere", async (look) => {
    const all = await parts(everywhere(look), { pictures: async (s) => new Map(s.map((x) => [x, picture])) });
    const xml = Object.entries(all).filter(([k]) => /^word\/(document|header|footer)/.test(k)).map(([, v]) => v).join("");
    // Only fields of our own.
    for (const x of fields(xml)) expect(x).toMatch(/^(TOC \\h \\o "1-\d"|PAGEREF \S+ \\h|PAGE|NUMPAGES|SEQ Figure \\\* MERGEFORMAT|=|- 1)$/);
    expect(xml).not.toMatch(/<w:(object|control|altChunk|subDoc)|<o:OLEObject/);
    // The text is there to read, without the characters XML has no room for.
    expect(words(xml)).toContain("bell null escape half\ufffd last");
    expect(words(xml)).toContain("DDEAUTO");
    expect(words(xml)).toContain("</w:t></w:r><w:r><w:instrText>");
    expect(outside(all)).toEqual([]);
  });

  it("only links to the web and to email addresses", async () => {
    const links = ["https://example.com/a", "http://example.com", "mailto:a@example.com", "javascript:alert(1)", "file:///c:/x.exe", "\\\\evil.example\\share", "ms-word:ofe|u|http://evil.example", "search-ms:query=x", "data:text/html,x", "//evil.example", "/settings", " JaVaScRiPt:alert(1)", "https://example.com/" + "a".repeat(5000), "http://[bad", '"https://example.com" onclick="x'];
    const all = await parts(report(doc(...links.map((href, i) => p({ type: "text", text: `link ${i}`, marks: [{ type: "link", attrs: { href } }] })))));
    expect(outside(all).map((r) => /Target="([^"]*)"/.exec(r)?.[1])).toEqual(["https://example.com/a", "http://example.com/", "mailto:a@example.com"]);
    for (const r of outside(all)) expect(r).toContain("relationships/hyperlink");
    expect(words(all["word/document.xml"]!)).toContain("link 14");
  });

  it("asks for no picture from another site", async () => {
    const asked: string[] = [];
    const src = ["https://evil.example/a.png", "//evil.example/b.png", "/\\evil.example/c.png", "file:///c.png", "/api/assets/ok", "data:text/html,<b>x</b>", "data:image/png;base64,AA=="];
    const template = `<div><img src="/api/assets/own" alt="Own" /><svg viewBox="0 0 9 9"><text>Drawn</text></svg></div>`;
    await parts(report(doc(...src.map((s): DocNode => ({ type: "figure", attrs: { src: s, alt: "A" } })), cmp("own", {})), { components: [{ name: "own", label: "", description: "", icon: "", inline: false, args: [], template, css: "", version: 1 } as unknown as CustomComponentSource] }), {
      pictures: async (s) => (asked.push(...s), new Map()),
    });
    expect(asked.slice(0, 3)).toEqual(["/api/assets/ok", "data:image/png;base64,AA==", "/api/assets/own"]);
    expect(asked[3]).toMatch(/^data:image\/svg\+xml,/);
    expect(asked).toHaveLength(4);
  });

  it("gives its pictures and parts names of its own", async () => {
    const all = await parts(everywhere(), { pictures: async (s) => new Map(s.map((x) => [x, picture])) });
    for (const path of Object.keys(all)) expect(path).toMatch(/^(\[Content_Types\]\.xml|_rels\/\.rels|docProps\/\w+\.xml|word\/[\w/.-]+)$/);
    expect(Object.keys(all).join()).not.toContain("..");
  });

  it("copes with lists and boxes inside each other without end", async () => {
    let node: DocNode = p("Deep");
    for (let i = 0; i < 40; i++) node = i % 2 ? { type: "bulletList", content: [{ type: "listItem", content: [p("x"), node] }] } : { type: "callout", attrs: { tone: "info" }, content: [node] };
    expect(words((await parts(report(doc(node))))["word/document.xml"]!)).toContain("Deep");
  });
});
