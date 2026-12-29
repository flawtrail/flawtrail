import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { BUILTIN_CATALOGUE, OVERRIDABLE_COMPONENTS, SAMPLE_META, SAMPLE_REPORT_DATA, THEME_CODE_FORMAT, componentContract, emptyReportData, parseThemeTokens, type ReportData } from "@flawtrail/core";
import { ComponentHost, checkThemeCode, createRenderContext, reportComponents } from "../src/index";
import { REPLACEMENT_STARTERS } from "../src/custom/index";

// What somebody starts from who draws a built-in component another way.

loadTexts();
const code = { format: THEME_CODE_FORMAT, templates: {}, styles: "", settings: { groups: [] }, components: REPLACEMENT_STARTERS };
const tokens = parseThemeTokens({ code });
const versions = [{ number: 1, name: "", date: "2026-11-20", author: "Kari Nordmann", kind: "delivery" as const, note: "First" }];

/** The words of a component, in the theme or as Flawtrail draws it. */
async function words(name: string, props: Record<string, unknown>, ours: boolean, report: ReportData): Promise<string> {
  const ctx = createRenderContext({ tokens, meta: { ...SAMPLE_META, fields: { floor: "Third" } }, report, versions, fieldDefs: [{ key: "floor", label: "Floor" }] as never, components: reportComponents(tokens, [], { without: ours ? [name] : [] }) });
  const html = await renderToString(createSSRApp({ render: () => h("div", [h(ComponentHost, { name, props, inline: false, ctx })]) }));
  expect(html).not.toContain("data-theme-error");
  return html.replace(/<!--[\s\S]*?-->|<wbr>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
const example = (name: string): Record<string, unknown> => ({
  ...Object.fromEntries(BUILTIN_CATALOGUE.find((c) => c.name === name)!.args.flatMap((a) => (a.default === undefined ? [] : [[a.key, a.default]]))),
  ...(name === "attack-path" && { id: SAMPLE_REPORT_DATA.attackPaths[0]!.id }),
  ...(name === "field" && { field: "floor" }),
});

describe("the template for replacing a built-in component", () => {
  it("is there for each one that can be, and works in a theme", () => {
    expect(Object.keys(REPLACEMENT_STARTERS).sort()).toEqual([...OVERRIDABLE_COMPONENTS].sort());
    expect(checkThemeCode(tokens, BUILTIN_CATALOGUE.map((c) => c.name))).toEqual([]);
  });

  it.each(OVERRIDABLE_COMPONENTS.map((n) => [n]))("%s reads only what the contract has, and says something about an empty report too", async (name) => {
    const known = new Set(componentContract(name).map((l) => l.path.split(/[.[]/)[1]));
    const { template } = REPLACEMENT_STARTERS[name]!;
    expect([...template.matchAll(/\bcomponent\.(\w+)/g)].map((m) => m[1]).filter((k) => !known.has(k))).toEqual([]);
    await words(name, example(name), false, emptyReportData());
  });

  it.each(OVERRIDABLE_COMPONENTS.map((n) => [n]))("%s says what the built-in one says", async (name) => {
    const [own, builtin] = [await words(name, example(name), false, SAMPLE_REPORT_DATA), await words(name, example(name), true, SAMPLE_REPORT_DATA)];
    expect(own).not.toBe("");
    // Whatever the order: each word, apart from the scales that only a drawing has.
    const list = (s: string) => new Set(s.split(" ").filter((w) => /\p{L}{2}/u.test(w)));
    const said = list(own);
    expect([...list(builtin)].filter((w) => !said.has(w))).toEqual([]);
  });
});
