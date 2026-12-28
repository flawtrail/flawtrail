// Colours by lightness, strength and hue (OKLCH), where equal steps look
// equal, and how well two of them stand apart. For accent.ts, look.ts and the
// helpers of report themes.

export type Lch = [l: number, c: number, h: number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const linear = (hex: string) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];

export function toLch(hex: string): Lch {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), Math.atan2(bb, a)];
}

/** The colour, with as much of its strength as a screen can show at that lightness. */
export function toHex([l, c, h]: Lch): string {
  for (let chroma = c; ; chroma -= 0.004) {
    const a = Math.max(0, chroma) * Math.cos(h);
    const b = Math.max(0, chroma) * Math.sin(h);
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
    if (chroma <= 0 || rgb.every((v) => v > -0.0005 && v < 1.0005)) return `#${rgb.map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0")).join("")}`;
  }
}

const luminance = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** Moves the lightness step by step until the colour stands out enough from each of these. */
export function readable([l, c, h]: Lch, step: number, ratio: number, against: string[]): Lch {
  let now: Lch = [l, c, h];
  while (now[0] > 0 && now[0] < 1 && against.some((x) => contrast(toHex(now), x) < ratio)) now = [Math.min(1, Math.max(0, now[0] + step)), c, h];
  return now;
}

export const alpha = (hex: string, a: number) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ")} / ${a})`;

/** "#fc0" and "#ffcc0080" as "#ffcc00". */
export function sixDigits(hex: string): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return "#000000";
  const v = m[1]!.toLowerCase();
  return `#${v.length === 3 ? [...v].map((d) => d + d).join("") : v.slice(0, 6)}`;
}

/** So much of the way from one colour to another, 0 to 1. */
export function mix(from: string, to: string, amount: number): string {
  const [a, b] = [from, to].map((hex) => [1, 3, 5].map((i) => parseInt(sixDigits(hex).slice(i, i + 2), 16)));
  const way = Math.min(1, Math.max(0, amount || 0));
  return `#${a!.map((v, i) => Math.round(v + (b![i]! - v) * way).toString(16).padStart(2, "0")).join("")}`;
}

/** The colour, or the nearest shade of it that text can be read in on this background. */
export function readableOn(hex: string, background: string, ratio = 4.5): string {
  const [colour, on] = [sixDigits(hex), sixDigits(background)];
  if (contrast(colour, on) >= ratio) return colour;
  const lighter = contrast("#ffffff", on) > contrast("#000000", on);
  // Black and white are the ends of the scale, where there would be no step to take.
  const [l, c, h] = toLch(colour);
  return toHex(readable([Math.min(0.999, Math.max(0.001, l)), c, h], lighter ? 0.01 : -0.01, ratio, [on]));
}
