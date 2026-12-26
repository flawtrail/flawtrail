import type { DocNode } from "@flawtrail/core";

// How wide the columns of a table are. Without Vue: the Word file uses it too.

/** How many cells one cell covers. Each becomes a column, and a browser takes up to a thousand. */
export const span = (v: unknown): number => Math.min(Math.max(Math.trunc(Number(v ?? 1)) || 1, 1), 100);

/** More than these don't fit on a page, and get no widths of their own. */
const MAX_COLUMNS = 200;

/** The width that somebody gave each column of a table, by its first row. */
export function columnWidths(first: DocNode): number[] {
  const cells = first.content ?? [];
  if (cells.reduce((n, c) => n + span(c.attrs?.colspan), 0) > MAX_COLUMNS) return [];
  return cells.flatMap((c) => {
    const cw = Array.isArray(c.attrs?.colwidth) ? c.attrs.colwidth : [];
    return Array.from({ length: span(c.attrs?.colspan) }, (_, i) => Number(cw[i]) || 0);
  });
}
