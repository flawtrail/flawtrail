// Text, links, colours and measures as a Word file takes them. Everything in a
// report was written by somebody else, so all of its text goes through clean().

// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
const HALF_PAIR = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Text without the characters XML has no room for: Word won't open a file with one of them. */
export function clean(v: unknown): string {
  return String(v ?? "").replace(NOT_XML, "").replace(HALF_PAIR, "\ufffd");
}

/** The same on one line, no longer than `max`. */
export function line(v: unknown, max = 255): string {
  const s = clean(v).replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).replace(HALF_PAIR, "")}…` : s;
}

/** Longer than this and Word calls the file damaged. */
const MAX_LINK = 2000;

/** An address a link in the file may lead to: web and email, nothing Word opens or fetches by itself. */
export function webLink(href: unknown): string | null {
  const s = clean(href).trim();
  if (!/^(https?|mailto):/i.test(s)) return null;
  try {
    const url = new URL(s).href;
    return url.length <= MAX_LINK ? url : null;
  } catch {
    return null;
  }
}

// --- colours -------------------------------------------------------------------

type Rgb = [number, number, number, number];

function parse(hex: string): Rgb | null {
  let h = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3,4}$/i.test(h)) h = [...h].map((c) => c + c).join("");
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(h)) return null;
  const at = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [at(0), at(2), at(4), h.length === 8 ? at(6) / 255 : 1];
}

const write = (rgb: number[]) => rgb.map((n) => Math.round(Math.min(Math.max(n, 0), 255)).toString(16).padStart(2, "0")).join("").toUpperCase();

/** A share of one colour over another, as CSS color-mix() does it. Word has no see-through colours. */
export function mix(over: string, share: number, under: string): string {
  const a = parse(over);
  const b = parse(under) ?? [255, 255, 255, 1];
  if (!a) return write(b.slice(0, 3));
  const s = share * a[3];
  return write([0, 1, 2].map((i) => a[i]! * s + b[i]! * (1 - s)));
}

/** "RRGGBB" as Word writes colours, or null for what isn't one. */
export function hex(color: unknown, under = "#ffffff"): string | null {
  const s = String(color ?? "");
  return parse(s) ? mix(s, 1, under) : null;
}

// --- measures: Word counts text in half points and everything else in twips (1/20 pt) or EMU ---

export const half = (pt: number) => Math.max(Math.round(pt * 2), 2);
export const twip = (pt: number) => Math.round(pt * 20);
export const mm = (n: number) => Math.round((n * 1440) / 25.4);
export const emu = (n: number) => Math.round(n * 36000);
/** Pixels, 96 to the inch, which docx measures pictures in. */
export const px = (twips: number) => twips / 15;
/** Borders are measured in eighths of a point. */
export const eighth = (pt: number) => Math.max(Math.round(pt * 8), 2);
