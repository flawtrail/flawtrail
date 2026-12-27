import { TACTICS } from "./list.ts";
import type { Mark } from "./marks.ts";

// Which techniques the findings of a test cover, by tactic.

export interface Covered {
  id: string;
  ref: string | null;
  title: string;
  severity: string;
}
export interface Cell {
  id: string;
  name: string;
  url: string;
  findings: Covered[];
}
export interface Column {
  id: string;
  name: string;
  cells: Cell[];
}

const NOW = new Map(TACTICS.map((t, order) => [t.id, { ...t, order }]));

/**
 * The tactics that have something, in the order of the matrix. A technique with
 * several tactics stands under each of them. Findings keep the names from when
 * somebody chose, but a tactic is one column, with the name it has now.
 */
export function cover(marked: { finding: Covered; marks: Mark[] }[]): Column[] {
  const columns = new Map<string, Column & { order: number }>();
  for (const { finding, marks } of marked)
    for (const m of marks)
      for (const t of m.tactics) {
        if (!columns.has(t.id)) columns.set(t.id, { ...(NOW.get(t.id) ?? t), cells: [] });
        const { cells } = columns.get(t.id)!;
        let cell = cells.find((c) => c.id === m.id);
        if (!cell) cells.push((cell = { id: m.id, name: m.name, url: m.url, findings: [] }));
        cell.findings.push(finding);
      }
  return [...columns.values()].sort((a, b) => a.order - b.order).map(({ id, name, cells }) => ({ id, name, cells: cells.sort((a, b) => (a.id < b.id ? -1 : 1)) }));
}

export const uncovered = (columns: Column[]): string[] => TACTICS.filter((t) => !columns.some((c) => c.id === t.id)).map((t) => t.name);
export const countOf = (columns: Column[]): number => new Set(columns.flatMap((c) => c.cells.map((x) => x.id))).size;
