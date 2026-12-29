import { ACCENT_RE, DEFAULT_ACCENT, accentShades } from "./accent.ts";
import { BUILTIN_FONTS, builtinFont, fontStack } from "./fonts.ts";
import { alpha, contrast, readable, toHex, toLch, type Lch } from "./oklch.ts";

// How the platform itself looks. An organisation picks a colour, the tint of
// the greys, the menu, corners and a typeface; each person picks text size,
// spacing and contrast. How reports look is a theme's business (theme.ts).
//
// Every CSS value here is made from one of the choices below. What someone
// typed never becomes CSS.

// ---------------------------------------------------------------------------
// The organisation's choices

/** The tint of the greys. `tinted` takes it from the organisation's colour. */
export const TONES = ["cool", "neutral", "warm", "tinted"] as const;
/** `light` follows the page, so it is dark in the dark appearance. */
export const MENU_STYLES = ["light", "dark", "colour"] as const;
export const CORNER_STYLES = ["sharp", "standard", "round"] as const;
/** What people see until they choose light or dark themselves. */
export const COLOR_MODES = ["system", "light", "dark"] as const;
export const TYPEFACES = BUILTIN_FONTS.filter((f) => f.category === "sans" || f.category === "serif").map((f) => f.family);
export const APP_TITLE_MAX = 40;
export const SIGN_IN_TEXT_MAX = 200;

export interface Look {
  /** "#1f5a6e" */
  accent: string;
  tone: (typeof TONES)[number];
  menu: (typeof MENU_STYLES)[number];
  corners: (typeof CORNER_STYLES)[number];
  /** A built-in font family, or "" for the usual two. */
  typeface: string;
  colorMode: (typeof COLOR_MODES)[number];
}
export const USUAL_LOOK: Readonly<Look> = { accent: DEFAULT_ACCENT, tone: "cool", menu: "light", corners: "standard", typeface: "", colorMode: "system" };

const oneOf = <T extends string>(all: readonly T[], v: unknown, usual: T): T => (all.includes(v as T) ? (v as T) : usual);

/** A look from what is stored or sent. Anything that isn't a choice becomes the usual one. */
export function lookOf(v: Partial<Record<keyof Look, unknown>>): Look {
  return {
    accent: typeof v.accent === "string" && ACCENT_RE.test(v.accent) ? v.accent : DEFAULT_ACCENT,
    tone: oneOf(TONES, v.tone, "cool"),
    menu: oneOf(MENU_STYLES, v.menu, "light"),
    corners: oneOf(CORNER_STYLES, v.corners, "standard"),
    typeface: oneOf(["", ...TYPEFACES], v.typeface, ""),
    colorMode: oneOf(COLOR_MODES, v.colorMode, "system"),
  };
}

// ---------------------------------------------------------------------------
// Each person's choices. styles/tokens.css has what they do.

export const TEXT_SIZES = ["small", "standard", "large", "larger"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
export const CONTRASTS = ["standard", "high"] as const;

export interface Display {
  textSize: (typeof TEXT_SIZES)[number];
  density: (typeof DENSITIES)[number];
  contrast: (typeof CONTRASTS)[number];
}
export function displayOf(v: Partial<Record<keyof Display, unknown>> | null | undefined): Display {
  return { textSize: oneOf(TEXT_SIZES, v?.textSize, "standard"), density: oneOf(DENSITIES, v?.density, "comfortable"), contrast: oneOf(CONTRASTS, v?.contrast, "standard") };
}

// ---------------------------------------------------------------------------
// Greys

const SURFACES = ["bg", "panel", "raised", "sunken", "line", "line-strong"] as const;
const TEXTS = ["ink", "ink-2", "muted", "faint"] as const;
type Greys = Record<(typeof SURFACES)[number] | "edge" | (typeof TEXTS)[number], string>;

/** The usual greys. The same as in styles/tokens.css. */
export const COOL_GREYS: { light: Greys; dark: Greys } = {
  light: { bg: "#f6f7fb", panel: "#ffffff", raised: "#ffffff", sunken: "#eef0f6", line: "#e3e5ef", "line-strong": "#c6cada", edge: "#878a99", ink: "#1c2035", "ink-2": "#42485e", muted: "#5a6177", faint: "#646b81" },
  dark: { bg: "#11121c", panel: "#191b29", raised: "#222535", sunken: "#131522", line: "#2c3043", "line-strong": "#44495f", edge: "#686e86", ink: "#f2f2fb", "ink-2": "#cacde0", muted: "#a2a7bf", faint: "#9297af" },
};
/** What text and fields stand on. */
const UNDER_TEXT = ["bg", "panel", "raised", "sunken"] as const;

const hue = (degrees: number) => (degrees * Math.PI) / 180;

/** The same lightness with another tint; text and the edge of a field move on until they stand out as well as they did. */
function greys(mode: "light" | "dark", tone: Look["tone"], accent: string): Greys {
  const usual = COOL_GREYS[mode];
  if (tone === "cool") return usual;
  const [, strength, accentHue] = toLch(accent);
  const tint = (hex: string, surface: boolean): Lch => {
    const [l, c] = toLch(hex);
    if (tone === "neutral") return [l, 0, 0];
    if (tone === "warm") return [l, c * (surface ? (mode === "light" ? 1.5 : 0.55) : 0.5), hue(70)];
    return [l, Math.min(strength, c * (surface ? (mode === "light" ? 2.4 : 1.5) : 1)), accentHue];
  };
  const out = Object.fromEntries(SURFACES.map((k) => [k, toHex(tint(usual[k], true))])) as Greys;
  out.edge = toHex(readable(tint(usual.edge, true), mode === "light" ? -0.004 : 0.004, 3, UNDER_TEXT.map((s) => out[s])));
  for (const k of TEXTS) {
    let lch = tint(usual[k], false);
    const reads = () => UNDER_TEXT.every((s) => contrast(toHex(lch), out[s]) >= Math.min(4.5, contrast(usual[k], usual[s])));
    while (!reads() && lch[0] > 0 && lch[0] < 1) lch = [Math.min(1, Math.max(0, lch[0] + (mode === "light" ? -0.004 : 0.004))), lch[1], lch[2]];
    out[k] = toHex(lch);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The menu in the organisation's colour: a deep shade of it with light text,
// the same in both appearances.

function colouredMenu(accent: string): Vars {
  const [l, c, h] = toLch(accent);
  const base = readable([Math.min(l, 0.46), c, h], -0.01, 7.5, ["#ffffff"]);
  const panel = toHex(base);
  const step = (by: number) => toHex([base[0] + by, c, h]);
  const active = step(0.09);
  const text = (lightness: number, ratio: number) => toHex(readable([lightness, Math.min(c, 0.03), h], 0.01, ratio, [panel, active]));
  const ink = text(0.98, 7);
  return {
    "--sk-bg": panel, "--sk-panel": panel, "--sk-raised": active, "--sk-sunken": step(-0.05),
    "--sk-line": step(0.08), "--sk-line-strong": step(0.18), "--sk-edge": toHex(readable([base[0] + 0.18, c, h], 0.01, 3, [panel, active])),
    "--sk-ink": ink, "--sk-ink-2": text(0.92, 5.5), "--sk-muted": text(0.84, 4.5), "--sk-faint": text(0.8, 4.5),
    "--sk-active": active, "--sk-hover": alpha("#ffffff", 0.08), "--sk-focus": ink,
    // What is selected stands out by its light text: the colour itself is the background here.
    "--sk-accent": ink, "--sk-accent-hover": "#ffffff", "--sk-accent-soft": active, "--sk-accent-ink": panel,
    "--sk-mark": ink, "--sk-mark-found": ink,
  };
}
/** The classes of the menu. A dark one is dark in the light appearance too. */
export const menuClass = (menu: Look["menu"]): string => ({ light: "", dark: "dark", colour: "dark sk-menu-colour" })[menu];

// ---------------------------------------------------------------------------
// Corners and type

const RADII = ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"] as const;
/** The usual corners are the same as in styles/tokens.css. */
export const CORNER_SIZES: Record<Look["corners"], readonly number[]> = {
  sharp: [0, 1, 2, 2, 2, 3, 3],
  standard: [3, 6, 9, 14, 12, 16, 24],
  round: [6, 10, 14, 20, 20, 26, 34],
};
/** Text and headings when nobody chose a typeface. The same as in styles/tokens.css. */
export const USUAL_FONTS = { "--sk-font-sans": '"Inter Variable", "Inter Fallback", ui-sans-serif, system-ui, sans-serif', "--sk-font-display": '"Manrope Variable", "Manrope Fallback", ui-sans-serif, system-ui, sans-serif' };
/** The families a page of the app is set in: for text and for headings. */
export const uiFonts = (typeface: string): string[] => (TYPEFACES.includes(typeface) ? [typeface] : ["Inter", "Manrope"]);

function fontVars(family: string): Vars {
  if (!TYPEFACES.includes(family)) return USUAL_FONTS;
  // What stands in for it until it has arrived is in styles/font-fallbacks.css.
  const { css } = builtinFont(family)!;
  const stack = fontStack(family).replace(css, `${css}, '${family} Fallback'`);
  return { "--sk-font-sans": stack, "--sk-font-display": stack };
}
const cornerVars = (corners: Look["corners"]): Vars => Object.fromEntries(RADII.map((r, i) => [`--sk-radius-${r}`, `${CORNER_SIZES[corners][i]}px`]));

// ---------------------------------------------------------------------------
// As CSS

export type Vars = Record<string, string>;

/** Every variable of a look, for one appearance: the page and the menu beside it. For an example in the middle of another page. */
export function lookVars(v: Look, mode: "light" | "dark"): { page: Vars; menu: Vars } {
  const colours = (m: "light" | "dark"): Vars => ({ ...Object.fromEntries(Object.entries(greys(m, v.tone, v.accent)).map(([k, c]) => [`--sk-${k}`, c])), ...accentShades(v.accent)[m] });
  const shared = { ...cornerVars(v.corners), ...fontVars(v.typeface) };
  return {
    page: { ...colours(mode), ...shared },
    menu: { ...colours(v.menu === "light" ? mode : "dark"), ...(v.menu === "colour" ? colouredMenu(v.accent) : {}) },
  };
}

const rule = (selector: string, vars: Vars) => (Object.keys(vars).length ? `${selector}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}` : "");

/**
 * What differs from the usual look, as CSS that is stronger than the style sheet's own; "" when
 * nothing does. With `system`, it also follows the browser on a page with styles/system.css.
 */
export function lookCss(look: Look, { system = false } = {}): string {
  const v = lookOf(look);
  const all = { light: lookVars(v, "light").page, dark: lookVars(v, "dark").page };
  const usual = { light: lookVars(USUAL_LOOK, "light").page, dark: lookVars(USUAL_LOOK, "dark").page };
  // A colour that changed in one appearance is given for both: the light rule is
  // also on the root, where it would win over the kit's own dark value.
  const differs = Object.keys(all.light).filter((k) => all.light[k] !== usual.light[k] || all.dark[k] !== usual.dark[k]);
  const isShared = (k: string) => /^--sk-(radius|font)-/.test(k);
  const changed = (m: "light" | "dark", shared: boolean) => Object.fromEntries(differs.filter((k) => isShared(k) === shared).map((k) => [k, all[m][k]!]));
  const dark = changed("dark", false);
  return [
    rule("html:root", changed("light", true)),
    rule("html:root,html .light", changed("light", false)),
    rule("html.dark,html .dark", dark),
    system && Object.keys(dark).length ? `@media (prefers-color-scheme:dark){${rule("html:root.sk-system", dark)}}` : "",
    rule("html .dark.sk-menu-colour", v.menu === "colour" ? colouredMenu(v.accent) : {}),
  ].join("");
}
