import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { accentShades, contrast, COOL_GREYS, CORNER_SIZES, DEFAULT_ACCENT, lookCss, lookVars, TYPEFACES, USUAL_FONTS, USUAL_LOOK } from "../src";
import { buttonClass, type ButtonVariant } from "../src/button";

// look.ts starts from what the style sheets say, so the two have to say the same.
const file = (name: string) => readFileSync(join(import.meta.dirname, "../src/styles", name), "utf8").replaceAll("\r\n", "\n");
const tokens = file("tokens.css");
const block = (selector: string) => {
  const from = tokens.indexOf(selector);
  expect(from, selector).toBeGreaterThan(-1);
  return tokens.slice(from, tokens.indexOf("\n}", from));
};
const LIGHT = ":root,\n.light {";
const DARK = "\n.dark {";
const colours = (selector: string) => Object.fromEntries([...block(selector).matchAll(/(--sk-[a-z0-9-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));

describe("the usual look", () => {
  it.each([["light", LIGHT], ["dark", DARK]] as const)("has the greys and the accent of the style sheet: %s", (mode, selector) => {
    const css = block(selector);
    for (const [k, v] of Object.entries(COOL_GREYS[mode])) expect(css).toContain(`--sk-${k}: ${v};`);
    for (const [k, v] of Object.entries(accentShades(DEFAULT_ACCENT)[mode])) expect(css).toContain(`${k}: ${v};`);
  });

  it("has its corners and typefaces", () => {
    for (const [i, r] of ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"].entries()) expect(tokens).toContain(`--sk-radius-${r}: ${CORNER_SIZES.standard[i]}px;`);
    for (const [k, v] of Object.entries(USUAL_FONTS)) expect(tokens).toContain(`${k}: ${v};`);
  });
});

describe("a page that follows the browser", () => {
  // Written from tokens.css: `pnpm --filter @flawtrail/design test -u` after a change there.
  it("has the same dark colours", async () => {
    const dark = block(DARK).slice(DARK.length).trimEnd().replaceAll("\n", "\n  ");
    await expect(`/* Written by test/styles.test.ts from the dark colours in tokens.css: they are used on\n   <html class="sk-system"> when the browser is dark. */\n@media (prefers-color-scheme: dark) {\n  :root.sk-system {${dark}\n  }\n}\n`).toMatchFileSnapshot("../src/styles/system.css");
  });

  it("gets the dark side of a look of its own too", () => {
    const look = { ...USUAL_LOOK, accent: "#0b7a55", menu: "colour" } as const;
    const css = lookCss(look, { system: true });
    const dark = /html\.dark,html \.dark(\{[^}]+\})/.exec(css)![1]!;
    expect(css).toContain(`@media (prefers-color-scheme:dark){html:root.sk-system${dark}}`);
    expect(lookCss(look)).toBe(css.replace(/@media [^{]+\{[^}]+\}\}/, ""));
    expect(lookCss(USUAL_LOOK, { system: true })).toBe("");
  });
});

describe("the parts", () => {
  const parts = file("parts.css");
  // What stands on what, by the names in tokens.css.
  const pairs = [...["info", "warning", "success", "accent", "danger"].map((t) => [t, `${t}-soft`]), ["warning", "attention-soft"], ["ink-2", "warning-soft"], ["ink-2", "danger-soft"], ["ink-2", "info-soft"], ["danger-ink", "danger"], ["accent-ink", "accent"], ...["critical", "high", "medium", "low", "info"].flatMap((s) => [[`sev-${s}-ink`, `sev-${s}-soft`]])] as [string, string][];
  it.each([["light", LIGHT], ["dark", DARK]] as const)("can be read: %s", (_, selector) => {
    const c = colours(selector);
    for (const [text, under] of pairs) expect(contrast(c[`--sk-${text}`]!, c[`--sk-${under}`]!), `${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
  });

  it("have every class that buttonClass gives", () => {
    const all = (["primary", "secondary", "ghost", "subtle", "danger", "accent"] satisfies ButtonVariant[]).flatMap((variant) => (["xs", "sm", "md"] as const).map((size) => buttonClass({ variant, size, square: true })));
    for (const name of new Set(all.join(" ").split(" "))) expect(parts, name).toMatch(new RegExp(`\\.${name}\\b(?!-)`));
    expect(buttonClass()).toBe("sk-button");
    expect(buttonClass({ variant: "primary", size: "md" })).toBe("sk-button sk-button-primary sk-button-md");
  });

  it("use only values that tokens.css has", () => {
    const names = new Set([...tokens.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]));
    for (const css of [parts, file("base.css")]) for (const [, name] of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(names, name).toContain(name);
  });
});

describe("typefaces that haven't arrived yet", () => {
  const css = file("font-fallbacks.css");
  it.each([...new Set([...TYPEFACES, "Inter", "Manrope"])])("have something the same size to stand in: %s", (family) => {
    const faces = css.split("@font-face").filter((f) => f.includes(`font-family: "${family} Fallback";`));
    expect(faces).toHaveLength(2);
    for (const f of faces) for (const k of ["size-adjust", "ascent-override", "descent-override"]) expect(f).toMatch(new RegExp(`${k}: \\d+\\.\\d%;`));
    const { page } = lookVars({ ...USUAL_LOOK, typeface: TYPEFACES.includes(family) ? family : "" }, "light");
    expect(`${page["--sk-font-sans"]} ${page["--sk-font-display"]}`).toContain(`${family} Fallback`);
  });
});

describe("high contrast", () => {
  const shares = Object.fromEntries([...block('html[data-contrast="high"]:root,').matchAll(/--sk-([a-z0-9-]+): color-mix\(in srgb, var\(--sk-ink\) (\d+)%, var\(--sk-panel\)\)/g)].map((m) => [m[1]!, Number(m[2]) / 100]));
  const mix = (a: string, b: string, share: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("")}`;

  it.each(["light", "dark"] as const)("has text at 7:1 or more and lines that show at 3:1: %s", (mode) => {
    const { ink, panel, bg, sunken, raised } = COOL_GREYS[mode];
    for (const text of ["ink-2", "muted", "faint"]) for (const under of [panel, bg, sunken, raised]) expect(contrast(mix(ink, panel, shares[text]!), under), `${text} on ${under}`).toBeGreaterThanOrEqual(7);
    expect(contrast(mix(ink, panel, shares["line-strong"]!), panel)).toBeGreaterThanOrEqual(3);
  });
});
