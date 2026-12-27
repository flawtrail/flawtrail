import type { Severity } from "../issues.ts";

// How people here described the CSV files of a tool that nothing else reads.
// A format is made in views/formats.ts, kept in the plugin's storage, and can
// travel to somebody else as a file. So whatever comes in is checked here.

export const FIELDS = ["title", "severity", "target", "description", "impact", "recommendation", "evidence", "references", "cve", "cwe", "cvss", "identifier"] as const;
export type Field = (typeof FIELDS)[number];
/** Where a part of the finding comes from: a column, or the same text for every row. */
export type Source = { column: string } | { text: string };

export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const satisfies readonly Severity[];
/** What becomes of a row: a severity, or nothing. */
export type Outcome = Severity | "leave";

export interface LeaveOut {
  column: string;
  /** Rows with one of the values, or rows with anything else. */
  is: boolean;
  /** "" is an empty cell. */
  values: string[];
}

export interface Format {
  /** What people call it. */
  label: string;
  /** A file with these columns is one of its files. Flawtrail reads this, the label and `off` too. */
  columns: string[];
  off: boolean;
  /** The columns of the example it was made with, for the lists in the form. */
  known: string[];
  fields: Partial<Record<Field, Source>>;
  /** The severity is a score from 0 to 10, as in CVSS. Otherwise it is a word, and `words` says what each one means. */
  scores: boolean;
  words: { word: string; means: Outcome }[];
  /** For a word that isn't in `words`. */
  otherwise: Outcome;
  leaveOut: LeaveOut[];
  /** Which rows are the same finding, seen in several places. */
  together: "title" | "identifier" | "none";
}

export const PREFIX = "format";
export const keyOf = (id: string) => `${PREFIX}:${id}`;

/** Names and values are the same whatever their capitals and spaces, as people type them. */
export const plain = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Names for the columns that can be told apart. An empty one is called by its
 * place, and the second "Host" is "Host (2)".
 */
export function columnNames(header: string[]): string[] {
  const taken = new Set<string>();
  return header.map((cell, i) => {
    const name = cell.trim().replace(/\s+/g, " ").slice(0, 190) || `Column ${i + 1}`;
    let free = name;
    for (let n = 2; taken.has(plain(free)); n++) free = `${name} (${n})`;
    taken.add(plain(free));
    return free;
  });
}

/**
 * What stands in the file for columns with these names. `all` has every name of
 * the table: "Host (2)" is the second "Host" only when there is a first one.
 * The made-up names of empty ones say nothing about a file.
 */
export function inFile(names: string[], all = names): string[] {
  const there = new Set(all.map(plain));
  const written = names.flatMap((name) => {
    if (/^Column \d+$/.test(name)) return [];
    const first = /^(.+) \(\d+\)$/.exec(name)?.[1];
    return [first && there.has(plain(first)) ? first : name];
  });
  return [...new Map(written.map((n) => [plain(n), n])).values()];
}

/** The columns that a format reads something from. */
export function columnsUsed(f: Pick<Format, "fields" | "leaveOut">): string[] {
  const names = [...FIELDS.flatMap((k) => (f.fields[k] && "column" in f.fields[k] ? [f.fields[k].column] : [])), ...f.leaveOut.map((r) => r.column)];
  return [...new Set(names)];
}

/** An id for a name: "Our phishing tool" is our-phishing-tool. The same name gives the same id, so a format that was made again still knows its findings. */
export function idFor(label: string, taken: string[]): string {
  const letters: Record<string, string> = { æ: "ae", ø: "o", å: "a", ß: "ss" };
  const base = label.toLowerCase().replace(/[æøåß]/g, (c) => letters[c]!).normalize("NFD").replace(/[^a-z0-9]+/g, (c) => (/^[\u0300-\u036f]+$/.test(c) ? "" : "-")).slice(0, 36).replace(/^-+|-+$/g, "") || "format";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

// ── Checking ──

const MAX_COLUMNS = 300;
const MAX_TEXT = 5000;
/** Flawtrail keeps values up to 64 kB. */
const MAX_SIZE = 60_000;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function wrong(what: string): never {
  throw new Error(`This format can't be used: ${what}.`);
}
function line(v: unknown, what: string, max = 200): string {
  if (typeof v !== "string" || v.length > max || /[\x00-\x1f\x7f]/.test(v)) return wrong(`${what} isn't a text of at most ${max} characters on one line`);
  return v.trim();
}
function list<T>(v: unknown, what: string, max: number, read: (item: unknown) => T): T[] {
  if (!Array.isArray(v) || v.length > max) return wrong(`${what} isn't a list of at most ${max}`);
  return v.map(read);
}
const names = (v: unknown, what: string) => {
  const all = list(v, what, MAX_COLUMNS, (n) => line(n, "the name of a column") || wrong("a column has no name"));
  return [...new Map(all.map((n) => [plain(n), n])).values()];
};
const oneOf = <T extends string>(v: unknown, options: readonly T[], what: string): T => (options.includes(v as T) ? (v as T) : wrong(`${what} is ${JSON.stringify(v)?.slice(0, 40)}, and can only be ${options.join(", ")}`));

/** A format from the form or from a file, or an error that says what is wrong with it. Everything it doesn't know is left out. */
export function checkedFormat(given: unknown): Format {
  if (!isObject(given)) return wrong("it has nothing in it");
  const label = line(given.label, "its name", 60) || wrong("it has no name");
  const outcomes = [...SEVERITIES, "leave"] as const;
  const fields: Format["fields"] = {};
  if (!isObject(given.fields)) return wrong("it doesn't say what is in which column");
  for (const field of FIELDS) {
    const source = given.fields[field];
    if (source === undefined || source === null) continue;
    if (!isObject(source)) wrong(`${field} has no column and no text`);
    if ("column" in source) fields[field] = { column: line(source.column, "the name of a column") || wrong("a column has no name") };
    else if (typeof source.text !== "string" || source.text.length > MAX_TEXT) wrong(`the text for ${field} is longer than ${MAX_TEXT} characters`);
    else if (source.text.trim()) fields[field] = { text: source.text.trim() };
  }
  if (!fields.title) wrong("it doesn't say where the title is");
  if (!fields.severity) wrong("it doesn't say where the severity is");
  if ("text" in fields.severity!) oneOf(fields.severity.text, SEVERITIES, "the severity");
  const together = oneOf(given.together, ["title", "identifier", "none"], "which rows go together");
  if (together === "identifier" && !fields.identifier) wrong("rows with the same identifier go together, but it doesn't say where the identifier is");
  const format: Format = {
    label,
    columns: names(given.columns, "the columns of its files"),
    off: given.off === true,
    known: names(given.known ?? [], "the columns of the example"),
    fields,
    scores: given.scores === true,
    words: list(given.words ?? [], "what the words mean", 200, (w) => (isObject(w) ? { word: line(w.word, "a word for a severity"), means: oneOf(w.means, outcomes, "what a word means") } : wrong("a word has no meaning"))),
    otherwise: oneOf(given.otherwise ?? "medium", outcomes, "what other words mean"),
    leaveOut: list(given.leaveOut ?? [], "the rows to leave out", 20, (r) =>
      isObject(r) ? { column: line(r.column, "the name of a column") || wrong("a column has no name"), is: r.is !== false, values: list(r.values, "the values to leave out", 200, (v) => line(v, "a value to leave out")) } : wrong("a rule for rows to leave out is empty"),
    ).filter((r) => r.values.length),
    together,
  };
  if (!format.columns.length) wrong("it doesn't say which columns its files have, so they can't be recognised");
  if (JSON.stringify(format).length > MAX_SIZE) wrong("it is larger than 60 kB");
  return format;
}

// ── As a file ──

const FILE = "flawtrail-csv-format";
export const FILE_ENDING = `.${FILE}.json`;

export function toFile({ off: _, ...format }: Format): string {
  return `${JSON.stringify({ [FILE]: 1, ...format }, null, 2)}\n`;
}

export function fromFile(text: string): Format {
  let json: unknown;
  try {
    json = text.length > MAX_SIZE * 4 ? null : JSON.parse(text);
  } catch {
    json = null;
  }
  if (!isObject(json) || !(FILE in json)) throw new Error(`That isn't a format. Choose a file that somebody saved with “Save as a file” here: its name ends with ${FILE_ENDING}`);
  if (json[FILE] !== 1) throw new Error("That format was made with a newer version of this plugin. Update the plugin first.");
  return checkedFormat({ ...json, off: false });
}
