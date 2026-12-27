import { STANDARD_THEME_CODE } from "@flawtrail/core";
import { describe, expect, it } from "vitest";
import { checkSharedTheme, renameComponents, usedComponents } from "../src/custom";
import { BUILT_IN } from "./built-in";

const component = (name: string, template: string, over = {}) => ({ name, label: name, description: "", icon: "puzzle", inline: false, template, css: "", args: [], enabled: true, ...over });
const theme = (over: { footer?: string; tokens?: object; components?: unknown[]; assets?: { id: string }[] } = {}) => ({
  tokens: { code: { ...STANDARD_THEME_CODE, templates: { ...STANDARD_THEME_CODE.templates, footer: over.footer ?? "<div />" } }, ...over.tokens },
  components: over.components ?? [],
  assets: over.assets ?? [],
});
const problems = (t: ReturnType<typeof theme>) => {
  const r = checkSharedTheme(t);
  return r.ok ? [] : r.problems;
};

describe("a shared theme", () => {
  it("works with what it brings along", () => {
    expect(problems(theme())).toEqual([]);
    const r = checkSharedTheme(theme({ footer: "<my-stamp />", components: [component("my-stamp", "<my-dot />"), component("my-dot", "<b>.</b>")], tokens: { cover: { image: { assetId: "a" } } }, assets: [{ id: "a" }] }));
    expect(r.ok && r.theme.components.map((c) => c.name)).toEqual(["my-stamp", "my-dot"]);
  });

  it.each(BUILT_IN.map((t) => [t.name, t] as const))("%s, which comes with Flawtrail, works like one", (_, t) => {
    expect(problems(t as never)).toEqual([]);
  });

  it("is refused with what is wrong", () => {
    expect(problems(theme({ footer: "<my-stamp />" }))).toEqual([expect.stringMatching(/^footer, line 1: .*my-stamp/)]);
    expect(problems(theme({ footer: '<img onerror="x()">' }))[0]).toMatch(/^footer, line 1/);
    expect(problems(theme({ components: [component("chart", "<b />")] }))).toEqual(['"chart" is the name of a built-in component.']);
    expect(problems(theme({ components: [component("my-stamp", "<script>x</script>")] }))[0]).toMatch(/^Component my-stamp, line 1/);
    expect(problems(theme({ components: [{ name: "my-stamp" }] }))[0]).toMatch(/^A component isn't valid/);
    expect(problems(theme({ tokens: { colors: { primary: "red" } } }))[0]).toMatch(/^colors\.primary/);
    expect(problems(theme({ tokens: { cover: { image: { assetId: "a" } } }, assets: [{ id: "b" }] }))).toEqual(['The picture or font "a" is missing.', 'The picture or font "b" isn\'t used.']);
  });

  it("can't bring a font under the name of one the app itself is set in", () => {
    for (const family of ["Schibsted Grotesk Variable", " inter variable", "Inter"]) expect(problems(theme({ tokens: { fonts: { custom: [{ family, assetId: "a" }] } }, assets: [{ id: "a" }] }))[0]).toMatch(/built in already/);
  });

  it("has the CSS of its components cleaned", () => {
    const r = checkSharedTheme(theme({ components: [component("my-stamp", "<b />", { css: "@import url(https://example.com/x.css); .a { color: red }" })] }));
    expect(r.ok && r.theme.components[0]!.css).not.toContain("example.com");
  });
});

describe("the components a theme uses", () => {
  const code = { ...STANDARD_THEME_CODE, templates: { footer: "<MyStamp/><p>my-other</p>", cover: '<div title="<not-this>"><my-box>x</my-box></div>' } };
  const library = [component("my-stamp", "<my-dot />"), component("my-dot", "<my-stamp />"), component("my-box", "<b />"), component("my-other", "<b />")];
  it("are found however they are written, with those inside them", () => {
    expect(usedComponents(code, library)).toEqual(["my-box", "my-dot", "my-stamp"]);
    expect(usedComponents(null, library)).toEqual([]);
  });
  it("get other names in tags only", () => {
    expect(renameComponents('<MyStamp a="my-stamp"/><my-stamp-big /><my-stamp>my-stamp</my-stamp>', new Map([["my-stamp", "my-stamp-2"]]))).toBe('<my-stamp-2 a="my-stamp"/><my-stamp-big /><my-stamp-2>my-stamp</my-stamp-2>');
  });
});
