import { areScores, type Example, guessFields, guessLabel, guessWords, type Values, valuesOf } from "../../src/formats/example.ts";
import { checkedFormat, type Field, type Format, inFile, type LeaveOut, type Outcome, plain } from "../../src/formats/format.ts";

// A format while somebody fills in the form. Unlike a finished one, words can
// be without a meaning, and the example it is made from is still there. The
// example never leaves the browser.

export interface Draft {
  /** Null for a new one. */
  id: string | null;
  label: string;
  off: boolean;
  fields: Format["fields"];
  scores: boolean;
  words: { word: string; means?: Outcome; rows?: number }[];
  otherwise: Outcome;
  leaveOut: LeaveOut[];
  together: Format["together"];
  known: string[];
  /** Columns that a file doesn't need to have. */
  optional: Set<string>;
  example: { name: string; text: string; table: Example; whole: boolean } | null;
}

export const severityValues = (d: Draft): Values | null => {
  const source = d.fields.severity;
  return d.example && source && "column" in source ? valuesOf(d.example.table, source.column) : null;
};

/** What the severities mean, from the example. `keep`: what somebody already decided. */
export function readSeverities(d: Draft, keep: boolean) {
  const values = severityValues(d);
  if (!values) return;
  const before = new Map((keep ? d.words : []).map((w) => [plain(w.word), w]));
  if (!keep) d.scores = areScores(values);
  const guessed = guessWords(values);
  const found = d.scores ? [] : guessed.map((w, i) => ({ ...w, means: before.get(plain(w.word))?.means ?? w.means, rows: values.list[i]!.rows }));
  const there = new Set(found.map((w) => plain(w.word)));
  d.words = [...found, ...[...before.values()].filter((w) => !there.has(plain(w.word))).map(({ word, means }) => ({ word, means }))];
}

export function fromExample(name: string, text: string, table: Example, whole: boolean): Draft {
  const fields = guessFields(table);
  const d: Draft = { id: null, label: guessLabel(name), off: false, fields, scores: false, words: [], otherwise: "medium", leaveOut: [], together: "title", known: table.names, optional: new Set(), example: { name, text, table, whole } };
  readSeverities(d, false);
  return d;
}

export function fromFormat(id: string | null, f: Format): Draft {
  const all = [...new Map([...f.known, ...f.columns].map((n) => [plain(n), n])).values()];
  const needed = new Set(f.columns.map(plain));
  const optional = all.filter((n) => !inFile([n], all).some((raw) => needed.has(plain(raw))));
  return { id, label: f.label, off: f.off, fields: { ...f.fields }, scores: f.scores, words: f.words.map((w) => ({ ...w })), otherwise: f.otherwise, leaveOut: f.leaveOut.map((r) => ({ ...r, values: [...r.values] })), together: f.together, known: all, optional: new Set(optional.map(plain)), example: null };
}

/** Another example for the same format. What it doesn't have isn't always there, so files don't need it. */
export function withExample(d: Draft, name: string, text: string, table: Example, whole: boolean) {
  const before = new Set(d.known.map(plain));
  const required = new Set(d.known.map(plain).filter((n) => !d.optional.has(n)));
  d.example = { name, text, table, whole };
  d.optional = new Set(table.names.map(plain).filter((n) => before.has(n) && !required.has(n)));
  for (const n of table.names) if (!before.has(plain(n))) d.optional.add(plain(n));
  d.known = table.names;
  readSeverities(d, true);
}

/** Everything that still has to be decided, in the order of the form. */
export function undecided(d: Draft): string[] {
  const out: string[] = [];
  const open = (d.scores ? [] : d.words).filter((w) => !w.means).map((w) => `“${w.word}”`);
  const { title } = d.fields;
  if (!title) out.push("Choose which column has the title.");
  else if ("text" in title && !title.text.trim()) out.push("Write the title that every finding gets.");
  if (!d.fields.severity) out.push("Choose which column has the severity, or the same for every finding.");
  const some = open.length > 3 ? [...open.slice(0, 3), `${open.length - 3} more`] : open;
  if (open.length) out.push(`Say what ${new Intl.ListFormat("en-GB").format(some)} ${open.length === 1 ? "means" : "mean"}, under Severities.`);
  if (!d.label.trim()) out.push("Give the format a name.");
  return out;
}

/** The format as it is now. `loose` is for the preview: what isn't decided yet counts as unknown. */
export function toFormat(d: Draft, loose = false): Format {
  const source = d.fields.severity;
  return checkedFormat({
    label: d.label.trim() || (loose ? "New format" : ""),
    off: d.off,
    known: d.known,
    columns: inFile(d.known.filter((n) => !d.optional.has(plain(n))), d.known),
    fields: loose && !d.fields.severity ? { ...d.fields, severity: { text: "medium" } } : d.fields,
    scores: !!source && "column" in source && d.scores,
    words: source && "column" in source ? d.words.filter((w) => w.means).map(({ word, means }) => ({ word, means })) : [],
    otherwise: d.otherwise,
    leaveOut: d.leaveOut.filter((r) => r.values.length),
    together: d.together === "identifier" && !d.fields.identifier ? "title" : d.together,
  });
}

/** Files are recognised by what every finding needs, so those columns can't be left out. */
export const alwaysNeeded = (d: Draft): Set<string> => new Set((["title", "severity"] as Field[]).flatMap((f) => (d.fields[f] && "column" in d.fields[f] ? [plain(d.fields[f].column)] : [])));
