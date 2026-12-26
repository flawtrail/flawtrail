// Names and descriptions come from the directory that is being tested. Anyone
// who can make an account there chooses them, so they are cleaned before they
// go anywhere, and cut when they are long.

/** Control characters, and invisible ones that can make text read differently from what it is. */
const INVISIBLE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** Text with an end, and without anything invisible in it. */
export function clean(text: string, max = 60_000): string {
  const t = text.replace(/\r\n?/g, "\n").replace(INVISIBLE, "").trim();
  return (t.length > max ? `${t.slice(0, max)}\n… ${t.length - max} more characters were left out.` : t).toWellFormed();
}

/** The same on one line, for names, titles and captions. */
export function oneLine(text: string, max = 300): string {
  const t = clean(text.slice(0, max * 4)).replace(/\s+/g, " ");
  return (t.length > max ? `${t.slice(0, max - 1)}…` : t).toWellFormed();
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const were = (n: number, one: string, many?: string) => `${plural(n, one, many)} ${n === 1 ? "was" : "were"}`;
export const yes = (v: boolean) => (v ? "yes" : "");

/** The same order everywhere, whatever the language of the server. */
export const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** "HELPDESK → ADM-KARI": who has something, and over what. */
export const pair = (from: string, to: string) => `${from} → ${to}`;

/** Unix seconds as a date. The files write 0 or -1 for never. */
export function day(seconds: number | undefined): string {
  if (seconds === undefined) return "not known";
  return seconds > 0 ? new Date(seconds * 1000).toISOString().slice(0, 10) : "never";
}

/** More rows say nothing new, and evidence has room for 64 kB. */
const MAX_ROWS = 150;
const MAX_CELL = 90;

/** A table that reads well in evidence, which is shown letter by letter. */
export function table(columns: string[], rows: string[][]): string {
  const shown = [columns, ...rows.slice(0, MAX_ROWS).map((r) => r.map((c) => oneLine(c, MAX_CELL)))];
  const widths = columns.map((_, i) => Math.max(...shown.map((r) => (r[i] ?? "").length)));
  const lines = shown.map((r) => r.map((c, i) => c.padEnd(widths[i]!)).join("  ").trimEnd());
  if (rows.length > MAX_ROWS) lines.push(`… ${rows.length - MAX_ROWS} more were left out.`);
  return lines.join("\n");
}
