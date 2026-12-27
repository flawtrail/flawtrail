import { csvHeader, csvRows, type ImportResultOutput } from "@flawtrail/plugin-kit";
import { cveLinks, cweOf, type Evidence, Issues, oneLine, plural, type Severity, severityOf, vectorOf, webLinks } from "../issues.ts";
import { withoutSecrets } from "../secrets.ts";
import { scoreOf } from "./example.ts";
import { columnNames, columnsUsed, type Field, FIELDS, type Format, inFile, type Outcome, plain } from "./format.ts";

// From the rows of a table to findings, the way a format says. The import and
// the preview in the form both use this, so what people see is what they get.

export interface Table {
  /** The names of the columns, as they stand in the file. */
  header: string[];
  rows: Iterable<string[]>;
}

/** A short number for a long text, so that two texts that start the same stay apart. */
function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 20)} ${hash(text)}` : text);

/** One target on each line, or "10.0.0.1, 10.0.0.2". A name with a comma in it, such as "Hansen, Kari", stays whole. */
export const targetsOf = (cell: string): string[] =>
  cell.split(/[\r\n]+/).flatMap((line) => {
    const parts = line.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
    return parts.length > 1 && parts.every((p) => /^\S*[.:@]\S*$/.test(p)) ? parts : [oneLine(line, 500)];
  }).filter(Boolean);

const linksIn = (text: string) => webLinks(text.match(/https?:\/\/[^\s<>"|]+/gi)?.map((l) => l.replace(/[.,;)\]]+$/, "")) ?? []);

export function findings(table: Table, format: Format, id: string, includeInformational: boolean): ImportResultOutput {
  const issues = new Issues();
  const at = new Map(columnNames(table.header).map((n, i) => [plain(n), i]));
  const header = table.header.map(plain);
  const indexOf = (column: string) => at.get(plain(column)) ?? -1;
  const reader = (field: Field): ((row: string[]) => string) => {
    const source = format.fields[field];
    if (!source) return () => "";
    if ("text" in source) return () => source.text;
    const i = indexOf(source.column);
    return (row) => row[i]?.trim() ?? "";
  };
  const read = Object.fromEntries(FIELDS.map((f) => [f, reader(f)])) as Record<Field, (row: string[]) => string>;

  const missing = columnsUsed(format).filter((c) => indexOf(c) < 0);
  if (missing.length) issues.warn(`The file doesn't have ${missing.length === 1 ? "the column" : "the columns"} ${missing.slice(0, 5).map((c) => `“${c}”`).join(", ")}, so what is read from ${missing.length === 1 ? "it" : "them"} is empty.`);

  const words = new Map(format.words.map((w) => [plain(w.word), w.means]));
  const unknown = new Map<string, number>();
  const fixed = format.fields.severity && "text" in format.fields.severity;
  const severityIn = (row: string[]): Outcome => {
    const cell = read.severity(row);
    if (fixed) return cell as Severity;
    const known = words.get(plain(cell));
    if (known) return known;
    const score = format.scores ? scoreOf(cell) : undefined;
    if (score !== undefined) return severityOf(score);
    unknown.set(cell, (unknown.get(cell) ?? 0) + 1);
    return format.otherwise;
  };

  const rules = format.leaveOut.map((r) => ({ i: indexOf(r.column), is: r.is, values: new Set(r.values.map(plain)) })).filter((r) => r.i >= 0);
  const left = { rules: 0, severity: 0, informational: 0, untitled: 0 };
  const said = new Map<string, string>();
  const shown = new Set<string>();
  const times = new Map<string, number>();

  for (const row of table.rows) {
    // Empty rows, and the names of the columns again in files that somebody put together.
    if (row.every((c, i) => !c.trim() || plain(c) === header[i])) continue;
    if (rules.some((r) => r.values.has(plain(row[r.i] ?? "")) === r.is)) {
      left.rules++;
      continue;
    }
    const title = oneLine(withoutSecrets(read.title(row)));
    if (!title) {
      left.untitled++;
      continue;
    }
    const severity = severityIn(row);
    if (severity === "leave") {
      left.severity++;
      continue;
    }
    if (severity === "info" && !includeInformational) {
      left.informational++;
      continue;
    }

    const where = targetsOf(read.target(row));
    const identifier = plain(read.identifier(row));
    const rule = short(format.together === "title" ? plain(title) : identifier || plain(title), 200);
    let group = id;
    if (format.together === "none") {
      // The same row in the next file is the same finding, and two equal rows in one file are two.
      const same = `${rule}\n${identifier ? "" : where.join(" ")}`;
      const n = (times.get(same) ?? 0) + 1;
      times.set(same, n);
      group = short([id, !identifier && where.join(" "), n > 1 && `#${n}`].filter(Boolean).join(" "), 300);
    }

    const key = `${rule}\n${group}`;
    const caption = where.length ? oneLine(where.join(", "), 200) : "Evidence";
    const evidence: Evidence[] = [];
    const show = (text: string, name: string) => {
      const seen = `${key}\n${hash(text)}`;
      if (!text || shown.has(seen)) return;
      shown.add(seen);
      evidence.push({ caption: name, text });
    };
    show(read.evidence(row), caption);
    // What is only told about one of the places would be lost.
    const description = read.description(row);
    const first = said.get(key);
    if (first === undefined) said.set(key, hash(description));
    else if (description && first !== hash(description)) show(description, where.length ? `About ${caption}` : "From another row");

    issues.add(rule, { severity, where, evidence, references: [...cveLinks(read.cve(row)), ...linksIn(read.references(row))] }, () => ({
      title,
      description: withoutSecrets(description),
      impact: withoutSecrets(read.impact(row)),
      recommendation: withoutSecrets(read.recommendation(row)),
      references: [],
      cwe: cweOf(read.cwe(row)),
      cvss: vectorOf(read.cvss(row)),
    }), group);
  }

  if (unknown.size) {
    const list = [...unknown].sort((a, b) => b[1] - a[1]);
    const names = list.slice(0, 5).map(([w]) => (w ? `“${oneLine(w, 40)}”` : "an empty cell")).join(", ");
    const rows = list.reduce((n, [, times]) => n + times, 0);
    issues.warn(`The format doesn't say what these severities mean: ${names}${list.length > 5 ? ` and ${list.length - 5} more` : ""}. ${plural(rows, "row")} ${format.otherwise === "leave" ? (rows === 1 ? "was left out" : "were left out") : `got the severity ${format.otherwise}`}.`);
    if (format.otherwise === "leave") {
      issues.skipped += rows;
      left.severity -= rows;
    }
  }
  issues.leave(left.rules, "row", "the format says so");
  issues.leave(left.severity, "row", "the format leaves out their severity");
  issues.leave(left.informational, "informational row", "include informational issues to import them");
  issues.leave(left.untitled, "row", "there is no title in it");
  return issues.result();
}

/** A whole file, for the import. */
export function readFile(text: string, format: Format, id: string, includeInformational: boolean): ImportResultOutput {
  // Somebody can choose the format for a file that isn't recognised. It has to have what every finding needs.
  const needed = columnsUsed({ fields: { title: format.fields.title, severity: format.fields.severity }, leaveOut: [] });
  const least = inFile(needed.length ? needed : columnsUsed(format), format.known);
  const header = csvHeader(text, format.columns) ?? csvHeader(text, least);
  if (!header) throw new Error(`This doesn't look like a file for “${format.label}”: no line has the columns ${least.slice(0, 5).map((c) => `“${c}”`).join(", ")}. Choose another scanner, or ask an administrator to change the format.`);

  let unclosed = false;
  const rows = csvRows(text, header.separator, 0, () => (unclosed = true));
  let names: string[] = [];
  for (let i = 0; i <= header.row; i++) names = rows.next().value ?? [];
  const result = findings({ header: names, rows }, format, id, includeInformational);
  if (unclosed) result.warnings = ["A quote in the file is never closed, so everything after it was read as one cell. Check that the last findings are there.", ...(result.warnings ?? [])].slice(0, 20);
  return result;
}
