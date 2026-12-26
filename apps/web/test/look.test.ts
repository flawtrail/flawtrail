import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { accentShades, contrast, COOL_GREYS, CORNER_SIZES, DEFAULT_ACCENT, lookVars, TYPEFACES, USUAL_FONTS, USUAL_LOOK } from "@flawtrail/core";

// packages/core/src/look.ts starts from what the style sheets say, so the two
// have to say the same.
const file = (p: string) => readFileSync(join(import.meta.dirname, "../../..", p), "utf8").replaceAll("\r\n", "\n");
const kit = file("packages/ui/src/styles/index.css");
const block = (selector: string) => {
  const from = kit.indexOf(selector);
  expect(from, selector).toBeGreaterThan(-1);
  return kit.slice(from, kit.indexOf("\n}", from));
};

describe("the usual look", () => {
  it.each([["light", ":root,\n.light {"], ["dark", "\n.dark {"]] as const)("has the greys and the accent of the style sheet: %s", (mode, selector) => {
    const css = block(selector);
    for (const [k, v] of Object.entries(COOL_GREYS[mode])) expect(css).toContain(`--sk-${k}: ${v};`);
    for (const [k, v] of Object.entries(accentShades(DEFAULT_ACCENT)[mode])) expect(css).toContain(`${k}: ${v};`);
  });

  it("has its corners and typefaces", () => {
    for (const [i, r] of ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"].entries()) expect(kit).toContain(`--sk-radius-${r}: ${CORNER_SIZES.standard[i]}px;`);
    for (const [k, v] of Object.entries(USUAL_FONTS)) expect(file("apps/web/app/assets/css/main.css")).toContain(`${k}: ${v};`);
  });
});

describe("typefaces that haven't arrived yet", () => {
  const css = file("apps/web/app/assets/css/font-fallbacks.css");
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
