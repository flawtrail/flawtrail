// Helpers for drawing in a template with SVG, and for making text fit.

const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0;

/** The point on a circle that is so much of a turn from the top, clockwise: 0.25 is on the right. */
export function pointOn(cx: number, cy: number, r: number, share: number): { x: number; y: number } {
  const angle = share * 2 * Math.PI;
  return { x: r3(cx + Math.sin(angle) * r), y: r3(cy - Math.cos(angle) * r) };
}

/**
 * The path of a piece of a ring, or of a slice when `inner` is 0. `from` and
 * `to` are shares of a turn, clockwise from the top. A whole turn is a ring:
 * one arc can't end where it starts, so that is two of them.
 */
export function arcPath(cx: number, cy: number, r: number, from: number, to: number, inner = 0): string {
  if (![cx, cy, r, from, to, inner].every((n) => Math.abs(n) < 1e9)) return "";
  const [start, end] = from <= to ? [from, to] : [to, from];
  const size = Math.min(end - start, 1);
  if (size <= 0) return "";
  const at = (radius: number, share: number) => {
    const { x, y } = pointOn(cx, cy, radius, share);
    return `${x},${y}`;
  };
  const line = (radius: number, a: number, b: number) => `A${r3(radius)},${r3(radius)} 0 ${Math.abs(b - a) > 0.5 ? 1 : 0} ${b > a ? 1 : 0} ${at(radius, b)}`;
  // The inner circle goes the other way round, which leaves the middle empty.
  const ring = (radius: number, way: 1 | -1) => `M${at(radius, start)} ${line(radius, start, start + 0.5 * way)} ${line(radius, start + 0.5 * way, start + way)} Z`;
  if (size > 0.9999) return inner > 0 ? `${ring(r, 1)} ${ring(inner, -1)}` : ring(r, 1);
  const stop = start + size;
  return `M${at(r, start)} ${line(r, start, stop)} L${inner > 0 ? `${at(inner, stop)} ${line(inner, stop, start)}` : at(0, 0)} Z`;
}

/** How wide letters are, as a share of the font size: the middle of the built-in fonts, in bold. */
const WIDTHS = new Map(
  Object.entries({ " '": 0.24, "ijl.,:;|!": 0.3, "ftI()[]{}-": 0.38, 'r1/"': 0.46, "szJ": 0.51, "acevxy57?L": 0.57, "ABCKPRTUVXY": 0.69, "DGHNOQØ&": 0.76, "wæ": 0.85, "mMÆ@%": 0.93, W: 1.02 }).flatMap(([letters, width]) => [...letters].map((c) => [c, width] as const)),
);
const letterWidth = (c: string): number => WIDTHS.get(c) ?? (c >= "ᄀ" ? 1 : 0.61);

/** The largest font size that gets the text into the width, both in the same unit. An estimate: no font is measured. */
export function fitSize(text: string, width: number, largest: number, smallest: number): number {
  let wide = 0;
  for (const c of text) wide += letterWidth(c);
  const size = wide ? width / wide : largest;
  return Math.round(Math.max(Math.min(size, largest), smallest) * 100) / 100 || largest;
}
