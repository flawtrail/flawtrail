// The organisation's own colour for buttons, links and marks. One colour is
// chosen; the shades for the light and the dark appearance follow from it, each
// moved lighter or darker until text in it, on it and beside it can be read.
// Severity and status colours never change.

import { alpha, readable, toHex, toLch } from "./oklch.ts";

export { contrast, mix, readableOn, sixDigits } from "./oklch.ts";

/** The colour of an installation that chose none. Its shades are in styles/tokens.css. */
export const DEFAULT_ACCENT = "#6046d8";
export const ACCENT_RE = /^#[0-9a-f]{6}$/;

export type AccentShades = Record<"--sk-accent" | "--sk-accent-hover" | "--sk-accent-soft" | "--sk-accent-ink" | "--sk-active" | "--sk-hover" | "--sk-focus", string>;

/** The usual colour's own shades, picked by eye. The same as in styles/tokens.css. */
const USUAL: { light: AccentShades; dark: AccentShades } = {
  light: { "--sk-accent": DEFAULT_ACCENT, "--sk-accent-hover": "#5035c8", "--sk-accent-soft": "#efecff", "--sk-accent-ink": "#ffffff", "--sk-active": "#eeebff", "--sk-hover": "rgb(92 78 188 / 0.055)", "--sk-focus": "#8974ed" },
  dark: { "--sk-accent": "#b6a7ff", "--sk-accent-hover": "#cabfff", "--sk-accent-soft": "#302b50", "--sk-accent-ink": "#201742", "--sk-active": "#302b50", "--sk-hover": "rgb(188 178 255 / 0.075)", "--sk-focus": "#ae9af9" },
};

/** The shades for both appearances. The neutral colours they are measured against are those in styles/tokens.css. */
export function accentShades(hex: string): { light: AccentShades; dark: AccentShades } {
  if (hex === DEFAULT_ACCENT) return USUAL;
  const [l, c, h] = toLch(hex);

  const soft = toHex([0.953, Math.min(c, 0.027), h]);
  const active = toHex([0.945, Math.min(c, 0.032), h]);
  const accent = readable([Math.min(l, 0.62), c, h], -0.01, 4.5, ["#ffffff", "#eef0f6", soft, active]);
  const light = toHex(accent);

  const darkSoft = toHex([0.31, Math.min(c, 0.066), h]);
  const lifted = readable([Math.min(0.9, Math.max(l, 0.76)), Math.min(c, 0.15), h], 0.01, 6, ["#222535", darkSoft]);
  const dark = toHex(lifted);

  return {
    light: {
      "--sk-accent": light,
      // A colour that is almost black gets lighter under the pointer; there is nothing darker.
      "--sk-accent-hover": toHex([accent[0] < 0.3 ? accent[0] + 0.12 : accent[0] - 0.05, c, h]),
      "--sk-accent-soft": soft,
      "--sk-accent-ink": "#ffffff",
      "--sk-active": active,
      "--sk-hover": alpha(light, 0.055),
      "--sk-focus": toHex(readable([0.65, Math.min(c, 0.17), h], -0.01, 3, ["#ffffff", "#eef0f6"])),
    },
    dark: {
      "--sk-accent": dark,
      "--sk-accent-hover": toHex([Math.min(0.97, lifted[0] + 0.06), Math.min(c, 0.12), h]),
      "--sk-accent-soft": darkSoft,
      "--sk-accent-ink": toHex(readable([0.25, Math.min(c, 0.08), h], -0.01, 7, [dark])),
      "--sk-active": darkSoft,
      "--sk-hover": alpha(dark, 0.075),
      "--sk-focus": toHex([lifted[0] - 0.04, Math.min(c, 0.14), h]),
    },
  };
}
