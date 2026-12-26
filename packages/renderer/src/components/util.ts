import type { Language } from "@flawtrail/core";

const LOCALES: Record<string, string> = { en: "en-GB", nb: "nb-NO" };

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function fmtNumber(v: unknown, lang: Language | string = "en", digits?: number): string {
  const n = num(v);
  if (n === null) return typeof v === "string" ? v : "";
  const abs = Math.abs(n);
  const maximumFractionDigits = digits ?? (abs >= 100 ? 0 : abs >= 10 ? 1 : 2);
  return new Intl.NumberFormat(LOCALES[lang] ?? "en-GB", { maximumFractionDigits }).format(n);
}

export function fmtCompact(n: number, lang: Language | string = "en"): string {
  return new Intl.NumberFormat(LOCALES[lang] ?? "en-GB", { notation: Math.abs(n) >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
}

/** Round axis ticks: 0..max split into ~count steps of 1/2/2.5/5 × 10^k. */
export function niceTicks(min: number, max: number, count = 4): { min: number; max: number; step: number; ticks: number[] } {
  const none = { min: 0, max: 1, step: 1, ticks: [0, 1] };
  if (!Number.isFinite(min) || !Number.isFinite(max)) return none;
  if (min === max) {
    if (max === 0) max = 1;
    else if (max > 0) min = 0;
    else max = 0;
  }
  const range = max - min;
  const raw = range / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  // Numbers that are too large or too close together for a computer have no steps in between.
  const steps = Math.round((hi - lo) / step);
  if (!(steps > 0 && steps <= count * 5) || !Number.isFinite(lo) || !Number.isFinite(hi)) return none;
  return { min: lo, max: hi, step, ticks: Array.from({ length: steps + 1 }, (_, i) => Number((lo + i * step).toFixed(10))) };
}

export function paletteColor(i: number): string {
  return `var(--d-c${(i % 6) + 1}, var(--d-primary))`;
}

export function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

export function rows(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((r) => r && typeof r === "object") as Record<string, unknown>[]) : [];
}
