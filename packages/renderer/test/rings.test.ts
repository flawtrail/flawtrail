import { fileURLToPath } from "node:url";
import { loadTexts } from "@flawtrail/i18n/files";
import { readThemeFolder } from "@flawtrail/plugin-kit/theme-folder";
import { describe, expect, it } from "vitest";
import { createSSRApp, h, type VNodeChild } from "vue";
import { renderToString } from "vue/server-renderer";
import { SAMPLE_META, SAMPLE_REPORT_DATA, build, composeReport, defaultMeta, type ReportSectionInput } from "@flawtrail/core";
import { openZip } from "@flawtrail/core/unzip";
import { createRenderContext, reportComponents } from "../src/index";
import { wordFile } from "../src/docx";
import { renderThemeDocument } from "../src/theme/engine";
import { checkThemeFiles } from "../src/theme/files";

// A theme from its folder to the pages and to Word: it draws a built-in
// component its own way, brings one along, and has a cover for Word.

loadTexts();
const { doc, p, cmp } = build;
const files = await readThemeFolder(fileURLToPath(new URL("./fixtures/rings", import.meta.url)));
const read = checkThemeFiles(files);
const { tokens } = read.checked!;
const SECTIONS: ReportSectionInput[] = [
  { id: "a", title: "In short", role: "executive-summary", content: doc(p("Four findings."), cmp("severity-summary", {}), cmp("theme-key-figure", { label: "Hosts", value: 14 })) },
  { id: "b", title: "Findings", role: "findings", content: doc(cmp("findings-table", {})) },
];
const content = composeReport(SECTIONS, SAMPLE_REPORT_DATA);

describe("a theme with components of its own", () => {
  it("is without problems, and says which Flawtrail it needs", () => {
    expect(read).toMatchObject({ problems: [], notes: [], theme: { minFlawtrail: "0.1.0-beta.19" } });
  });

  it("draws the pages", async () => {
    const ctx = createRenderContext({ tokens, meta: SAMPLE_META, report: SAMPLE_REPORT_DATA, components: reportComponents(tokens, []) });
    const nodes = (): VNodeChild => renderThemeDocument(ctx, content);
    const html = (await renderToString(createSSRApp({ render: () => h("div", [nodes()]) }))).replace(/<!--[\s\S]*?-->/g, "");
    const [cover, summary, rest] = html.split(/(?=<div [^>]*data-(?:sheet|flow-src)=)/).slice(1).map((x) => x.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
    expect(cover).toContain(SAMPLE_META.title);
    expect(cover).not.toContain("for Word");
    expect(summary).toMatch(/In short.*Four findings\..*4 .*Critical 0 High 1.*14 Hosts.*Contrast on the cover/);
    expect(rest).toContain("F-01");
    expect(rest).not.toContain("Four findings");
    // A ring of four quarters, in the severities' colors.
    const pieces = html.match(/<path [^>]*stroke="#ffffff"[^>]*>/g)!.filter((x) => x.includes('d="M'));
    expect(pieces.map((x) => /fill="([^"]+)"/.exec(x)![1])).toEqual((["high", "medium", "low", "info"] as const).map((s) => tokens.severity[s]));
  });

  it("makes the Word file", async () => {
    const pictures: string[] = [];
    const file = await wordFile({ content, meta: defaultMeta(SAMPLE_META), data: SAMPLE_REPORT_DATA, tokens, components: [], fields: [], versions: [] }, { pictures: async (s) => (pictures.push(...s), new Map()) });
    let xml = "";
    for (const e of await openZip(new Blob([new Uint8Array(file)]), "report.docx")) if (e.path === "word/document.xml") xml = Buffer.from(await e.read()).toString("utf8");
    const text = xml.split("</w:p>").map((x) => [...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join("")).join("\n");
    expect(text).toContain("Kelpie Pay, for Word");
    expect(text).toContain("14 Hosts (Word)");
    expect(text).toMatch(/Critical\n0\nHigh\n1/);
    expect(pictures.map(decodeURIComponent).filter((x) => x.includes("1 high, 1 medium") || /<path[^>]+A48,48/.test(x))).toHaveLength(1);
  });
});
