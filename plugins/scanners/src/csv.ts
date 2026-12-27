import { csvRows } from "@flawtrail/plugin-kit";

// Tables as CSV, from scanners whose columns are known.

export interface Table {
  /** The names of the columns, in capitals. */
  columns: string[];
  rows: Iterable<(...names: string[]) => string>;
}

/**
 * The table whose first line has these columns next to each other. What stands
 * above it, such as the name of the report, is left out. Every row is a
 * function that gives a cell by its column, or by the first of several names
 * that the table has.
 */
export function csvTable(text: string, ...known: string[]): Table | null {
  const line = new RegExp(`^(?:[^\\r\\n]*[,;\\t])?"?${known.join('"?([,;\\t])"?')}"?(?=[,;\\t\\r\\n]|$)`, "im").exec(text);
  if (!line) return null;
  const rows = csvRows(text, line[1]!, line.index);
  const columns = (rows.next().value ?? []).map((c: string) => c.trim().toUpperCase());
  const index = new Map<string, number>(columns.map((c: string, i: number) => [c, i]));
  return {
    columns,
    rows: (function* () {
      for (const row of rows) yield (...names: string[]) => row[index.get(names.find((n) => index.has(n)) ?? "") ?? -1]?.trim() ?? "";
    })(),
  };
}
