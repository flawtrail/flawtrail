// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { SAMPLE_DOCUMENT, SAMPLE_META, SAMPLE_REPORT_DATA, STANDARD_THEME_CODE, build, defaultMeta, parseThemeTokens, type ReportFindingField } from "@flawtrail/core";
import { openZip } from "@flawtrail/core/unzip";
import { BUILTIN_COMPONENTS, ComponentHost, checkThemeCode, createRenderContext } from "../src/index";
import { buildTemplateScope } from "../src/custom/index";
import { wordFile } from "../src/docx";
import { renderThemeDocument } from "../src/theme/engine";
import { BUILT_IN } from "./built-in";

// What a theme asks for on findings is in every layout and in the Word file.
// Somebody else can have made the theme, and anybody on the team fills it in.

const EVIL = `<img src=x onerror="alert(1)">`;
const field = (key: string, label: string, text: string, type: ReportFindingField["type"] = "text"): ReportFindingField => ({ key, label, type, value: text, text });
const filled = [field("floor", `Floor ${EVIL}`, `3 {{ doc.title }} ${EVIL}`), field("plan", "Plan", "https://example.com/plan?a=1&b=2", "url"), field("trap", "Trap", "javascript:alert(1)", "url")];
const data = { ...SAMPLE_REPORT_DATA, findings: SAMPLE_REPORT_DATA.findings.map((f, i) => (i ? f : { ...f, fields: filled })) };
const first = data.findings[0]!;

const looks: [string, object][] = [...BUILT_IN.map((t): [string, object] => [t.id, t.tokens]), ["standard code", { code: STANDARD_THEME_CODE }]];
const context = (look: object) => createRenderContext({ tokens: parseThemeTokens(look), meta: SAMPLE_META, report: data, components: BUILTIN_COMPONENTS });

describe("what a theme asks for on findings", () => {
  it.each(looks)("is printed with the finding in %s, as text", async (_name, look) => {
    const ctx = context(look);
    const html = await renderToString(createSSRApp({ render: () => h("div", [h(ComponentHost, { name: "finding", props: { id: first.id }, inline: false, ctx })]) }));
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector("img[src=x], [onerror]")).toBeNull();
    const text = box.textContent!.replace(/\s+/g, " ");
    for (const f of filled) expect(text).toContain(f.label);
    expect(text).toContain(`3 {{ doc.title }} ${EVIL}`);
    expect(box.querySelector('a[href="https://example.com/plan?a=1&b=2"]')!.textContent).toBe("https://example.com/plan?a=1&b=2");
    expect(text).toContain("javascript:alert(1)");
    expect(html).not.toMatch(/href="\s*javascript/i);
  });

  it.each(looks)("is in the Word file of %s", async (_name, look) => {
    const file = await wordFile({ content: build.doc(build.cmp("finding", { id: first.id })), data, components: [], fields: [], versions: [], meta: defaultMeta(SAMPLE_META), tokens: parseThemeTokens(look) }, { pictures: async () => new Map() });
    const parts: Record<string, string> = {};
    for (const e of await openZip(new Blob([new Uint8Array(file)]), "report.docx")) if (/document\.xml(\.rels)?$/.test(e.path)) parts[e.path.split("/").at(-1)!] = Buffer.from(await e.read()).toString("utf8");
    expect(parts["document.xml"]).toContain("Floor &lt;img");
    expect(parts["document.xml"]).toContain("javascript:alert(1)");
    expect(parts["document.xml.rels"]).toContain('Target="https://example.com/plan?a=1&amp;b=2"');
    expect(parts["document.xml.rels"]).not.toMatch(/Target="javascript/i);
  });

  it("can be put anywhere by a template, by its key", async () => {
    const finding = `<div><b>{{ finding.fields.floor }}</b><i v-if="finding.fields.wing">empty</i><u>{{ finding.asked.length }}</u></div>`;
    const tokens = { findingFields: [{ key: "floor", label: "Floor" }], code: { ...STANDARD_THEME_CODE, templates: { ...STANDARD_THEME_CODE.templates, finding } } };
    expect(checkThemeCode(parseThemeTokens(tokens), BUILTIN_COMPONENTS.map((c) => c.name))).toEqual([]);
    const html = await renderToString(createSSRApp({ render: () => h("div", [renderThemeDocument(context(tokens), SAMPLE_DOCUMENT)]) }));
    expect(html).toContain("<b>3 {{ doc.title }} &lt;img");
    expect(html).toContain("<u>3</u>");
    expect(html).toContain("<u>0</u>");
    expect(html).not.toContain("<i>");
  });

  it("is there for the components of the library", () => {
    const { report } = buildTemplateScope(context({}), {}) as { report: { findings: { fields: Record<string, string> }[] } };
    expect(report.findings[0]!.fields).toEqual({ floor: filled[0]!.text, plan: filled[1]!.text, trap: "javascript:alert(1)" });
    expect(report.findings[1]!.fields).toEqual({});
  });
});
