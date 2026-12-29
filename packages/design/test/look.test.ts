import { describe, expect, it } from "vitest";
import { contrast, COOL_GREYS, DEFAULT_ACCENT, displayOf, lookCss, lookOf, lookVars, MENU_STYLES, TONES, TYPEFACES, USUAL_LOOK, type Look } from "../src";

const look = (v: Partial<Look>): Look => ({ ...USUAL_LOOK, ...v });
const ACCENTS = [DEFAULT_ACCENT, "#2563c9", "#0f6e75", "#2c7a3f", "#a85a08", "#9c2f7a", "#3c4454", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff", "#000000", "#ffffff", "#808080", "#e21d6b", "#7a1f2b", "#8fd0ff"];
const TEXTS = ["ink", "ink-2", "muted", "faint"] as const;
const UNDER = ["bg", "panel", "raised", "sunken"] as const;

describe("the usual look", () => {
  it("needs no CSS", () => {
    expect(lookCss(USUAL_LOOK)).toBe("");
    // Light or dark to start with is up to the browser.
    expect(lookCss(look({ colorMode: "dark" }))).toBe("");
  });
});

describe("greys", () => {
  it.each(TONES.flatMap((tone) => (tone === "tinted" ? ACCENTS : [DEFAULT_ACCENT, "#ffff00", "#0f6e75"]).map((accent) => [tone, accent] as const)))("%s with %s read as well as the usual ones, light and dark", (tone, accent) => {
    for (const mode of ["light", "dark"] as const) {
      const { page } = lookVars(look({ tone, accent }), mode);
      for (const text of TEXTS) for (const under of UNDER) {
        const usual = contrast(COOL_GREYS[mode][text], COOL_GREYS[mode][under]);
        expect(contrast(page[`--sk-${text}`]!, page[`--sk-${under}`]!), `${mode}: ${text} on ${under}`).toBeGreaterThanOrEqual(Math.min(4.5, usual));
      }
      for (const under of UNDER) expect(contrast(page["--sk-edge"]!, page[`--sk-${under}`]!), `${mode}: the edge of a field on ${under}`).toBeGreaterThanOrEqual(3);
      for (const under of [...UNDER, "accent-soft", "active"]) expect(contrast(page["--sk-accent"]!, page[`--sk-${under}`]!), `${mode}: accent on ${under}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("without a tint are grey, and a colourless organisation gets the same", () => {
    for (const v of [look({ tone: "neutral" }), look({ tone: "tinted", accent: "#808080" })]) {
      const { page } = lookVars(v, "dark");
      for (const k of ["bg", "ink", "line"]) expect(page[`--sk-${k}`]).toMatch(/^#([0-9a-f]{2})\1\1$/);
    }
  });
});

describe("the menu", () => {
  it.each(ACCENTS)("in %s can be read, also what is selected", (accent) => {
    for (const mode of ["light", "dark"] as const) {
      const { menu } = lookVars(look({ menu: "colour", accent }), mode);
      for (const text of [...TEXTS, "accent"]) for (const under of ["panel", "active", "sunken"]) expect(contrast(menu[`--sk-${text}`]!, menu[`--sk-${under}`]!), `${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(menu["--sk-accent-ink"]!, menu["--sk-accent"]!)).toBeGreaterThanOrEqual(4.5);
      for (const seen of ["focus", "edge"]) expect(contrast(menu[`--sk-${seen}`]!, menu["--sk-panel"]!), seen).toBeGreaterThanOrEqual(3);
    }
  });

  it("follows the page unless it is dark or coloured", () => {
    for (const menu of MENU_STYLES) {
      const light = lookVars(look({ menu, tone: "warm" }), "light");
      const dark = lookVars(look({ menu, tone: "warm" }), "dark");
      if (menu === "light") expect(light.menu["--sk-panel"]).toBe(light.page["--sk-panel"]);
      else expect(light.menu).toEqual(dark.menu);
    }
  });
});

describe("a look as CSS", () => {
  it("holds only what changed", () => {
    expect(lookCss(look({ corners: "sharp" }))).toBe("html:root{--sk-radius-xs:0px;--sk-radius-sm:1px;--sk-radius-md:2px;--sk-radius-lg:2px;--sk-radius-xl:2px;--sk-radius-2xl:3px;--sk-radius-3xl:3px}");
    const accent = lookCss(look({ accent: "#0b7a55" }));
    expect(accent).toMatch(/^html:root,html \.light\{--sk-accent:#[0-9a-f]{6};/);
    expect(accent).not.toMatch(/--sk-(ink|radius|font)/);
    expect(lookCss(look({ menu: "colour" }))).toMatch(/^html \.dark\.sk-menu-colour\{/);
    for (const typeface of TYPEFACES) expect(lookCss(look({ typeface }))).toContain("--sk-font-sans:'");
  });

  it("gives a changed colour for both appearances, so the light one can't show in the dark", () => {
    for (const tone of TONES) for (const accent of ACCENTS) {
      const css = lookCss(look({ tone, accent, menu: "dark" }));
      const names = (selector: string) => [...(css.split(selector)[1]?.split("}")[0] ?? "").matchAll(/(--sk-[a-z0-9-]+):/g)].map((m) => m[1]);
      expect(names("html:root,html .light{"), `${tone} ${accent}`).toEqual(names("html.dark,html .dark{"));
    }
  });

  it("takes choices and nothing else", () => {
    const evil = "x;}body{display:none}</style><script>";
    for (const k of ["accent", "tone", "menu", "corners", "typeface", "colorMode"] as const) {
      expect(lookOf({ [k]: evil }), k).toEqual(USUAL_LOOK);
      expect(lookCss({ ...USUAL_LOOK, [k]: evil } as Look), k).toBe("");
    }
    for (const accent of ["", "red", "#fff", "#0B7A55", null, 7]) expect(lookOf({ accent }).accent).toBe(DEFAULT_ACCENT);
    expect(lookOf({})).toEqual(USUAL_LOOK);
    expect(displayOf({ textSize: evil, density: 3, contrast: "high" })).toEqual({ textSize: "standard", density: "comfortable", contrast: "high" });
    expect(displayOf(null)).toEqual({ textSize: "standard", density: "comfortable", contrast: "standard" });
  });
});
