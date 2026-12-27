import { csvRows } from "@flawtrail/plugin-kit";
import { cweOf, vectorOf } from "../issues.ts";
import { columnNames, type Field, FIELDS, type Format, type Outcome, plain, type Source } from "./format.ts";

// Reads a file that nobody described yet: which character is between the cells,
// where the names of the columns are, and what is probably in each of them.
// People see all of it and correct what is wrong.

export interface Example {
  /** The names as they stand in the file, and made so that each is there once. */
  header: string[];
  names: string[];
  rows: string[][];
  /** The first lines that have something in them, and which one has the names. People can say that it is another one. */
  lines: string[];
  line: number;
}

const SEPARATORS = [";", ",", "\t", "|"];
const HEAD = 64 * 1024;
const LINES = 20;
const filled = (row: string[]) => row.filter((c) => c.trim()).length;

/** The first rows as each separator would cut them. The right one gives many rows of the same width. */
function cut(text: string): { separator: string; first: string[][] } {
  const head = text.slice(0, HEAD);
  const said = /^\s*"?sep=(.)/i.exec(head)?.[1];
  let best = { separator: ";", first: [] as string[][], score: -1 };
  for (const separator of said && SEPARATORS.includes(said) ? [said] : SEPARATORS) {
    const first: string[][] = [];
    for (const row of csvRows(head, separator)) if (first.push(row) === 30) break;
    const widths = new Map<number, number>();
    for (const row of first) if (row.length > 1) widths.set(row.length, (widths.get(row.length) ?? 0) + 1);
    const [width, times] = [...widths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
    const score = (times / Math.max(1, first.length)) * Math.min(width, 12);
    if (score > best.score) best = { separator, first, score };
  }
  return best;
}

/** The names are the first line that is about as full as the fullest. Lines above the table have less in them. */
function namesIn(first: string[][]): number {
  const most = Math.max(...first.map(filled));
  const enough = most > 3 ? Math.min(most - 1, Math.ceil(most * 0.8)) : most;
  return Math.max(0, first.slice(0, LINES).findIndex((r) => filled(r) >= enough));
}

/** `line`: where the names are, when people said so. */
export function readExample(text: string, line?: number): Example {
  if (/^\s*(?:<[?!a-z]|\{\s*"|\[\s*\{)/i.test(text)) throw new Error("This is an XML or JSON file, not a table. If the tool can also save its results as CSV, use that.");
  const { separator, first } = cut(text);
  if (first.length < 2) throw new Error(first.length ? "There is nothing below the names of the columns. Choose a file with some results in it." : "There is no table in this file. It needs a line with the names of the columns, and the results below it.");
  const at = line ?? namesIn(first);
  let header: string[] = [];
  const rows: string[][] = [];
  let n = 0;
  for (const row of csvRows(text, separator)) {
    if (n === at) header = row;
    // Rows of empty cells are what a spreadsheet leaves behind.
    else if (n > at && filled(row)) rows.push(row);
    n++;
  }
  while (header.length > 1 && !header.at(-1)!.trim() && !rows.some((r) => r[header.length - 1]?.trim())) header.pop();
  if (!rows.length) throw new Error("There is nothing below the names of the columns. Choose a file with some results in it.");
  return { header, names: columnNames(header), rows, line: at, lines: first.slice(0, LINES).map((r) => r.map((c) => c.trim()).filter(Boolean).join(", ").slice(0, 120)) };
}

/** Whether the first line is a row of results: those have numbers, dates and addresses, and names don't. */
export const looksLikeResults = (e: Example): boolean => e.names.filter((n) => /^[\d.,:/-]+$|^https?:\/\/|^\d{4}-\d\d-\d\d|^\d{1,3}(?:\.\d{1,3}){3}/.test(n)).length > 0;

export interface Values {
  /** Each different one and how many rows have it, the most common first. */
  list: { value: string; rows: number }[];
  /** There are more than that. */
  more: boolean;
}

/** The different values in a column. */
export function valuesOf({ names, rows }: Example, column: string, most = 40): Values {
  const i = names.findIndex((n) => plain(n) === plain(column));
  const seen = new Map<string, { value: string; rows: number }>();
  if (i < 0) return { list: [], more: false };
  for (const row of rows) {
    const value = (row[i] ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
    const known = seen.get(plain(value));
    if (known) known.rows++;
    else if (seen.size > 2000) break;
    else seen.set(plain(value), { value, rows: 1 });
  }
  return { list: [...seen.values()].sort((a, b) => b.rows - a.rows).slice(0, most), more: seen.size > most };
}

/** The first cell of a column that has something in it. */
export function sampleOf({ names, rows }: Example, column: string): string {
  const i = names.findIndex((n) => plain(n) === plain(column));
  return (i < 0 ? "" : rows.find((r) => r[i]?.trim())?.[i]?.trim()) ?? "";
}

// ── Guessing ──

/** Names that tools and people give their columns, the surest first. In English, Norwegian, Swedish, Danish, German and French. */
const NAMES: Record<Field, string> = {
  title: "title|finding|finding title|finding name|vulnerability|vulnerability name|issue|issue name|problem|name|rule|rule name|check|check name|summary|subject|test|tittel|funn|sårbarhet|avvik|navn|emne|titel|sårbarhed|fund|problem|namn|schwachstelle|befund|name|titre|vulnérabilité|nom",
  severity: "severity|severity level|risk|risk level|risk rating|criticality|priority|rating|level|threat|threat level|cvss score|cvss base score|cvss3 score|base score|score|cvss|alvorlighet|alvorlighetsgrad|alvorsgrad|risiko|risikonivå|kritikalitet|prioritet|nivå|allvarlighetsgrad|risk|prioritering|alvorlighed|alvor|schweregrad|kritikalität|priorität|gravité|criticité|sévérité|priorité",
  target: "target|targets|affected|affected asset|affected assets|affected host|asset|asset name|host|hostname|host name|server|system|ip|ip address|address|url|location|resource|resource id|device|machine|computer|application|app|endpoint|user|username|account|email|e-mail|email address|recipient|file|path|mål|berørt|vert|vertsnavn|maskin|tjener|enhet|ip-adresse|adresse|bruker|brukernavn|konto|epost|e-post|e-postadresse|mottaker|ressurs|fil|värd|användare|enhed|bruger|ziel|betroffen|rechner|gerät|benutzer|cible|hôte|serveur|adresse ip|utilisateur",
  description: "description|what happened|details|detail|finding description|vulnerability description|explanation|synopsis|text|message|information|observation|beskrivelse|hva skjedde|detaljer|forklaring|tekst|observasjon|beskrivning|beskrivelse|beschreibung|erklärung|détails|explication",
  impact: "impact|consequence|consequences|risk description|business impact|threat description|konsekvens|konsekvenser|påvirkning|effekt|påverkan|auswirkung|auswirkungen|conséquence|conséquences",
  recommendation: "recommendation|recommendations|remediation|solution|fix|how to fix|mitigation|advice|action|corrective action|remediation steps|resolution|anbefaling|anbefalinger|tiltak|løsning|utbedring|rekommendation|åtgärd|lösning|løsning|empfehlung|maßnahme|lösung|behebung|recommandation|remédiation|correction",
  evidence: "evidence|proof|proof of concept|poc|output|plugin output|tool output|result|results|actual value|raw|bevis|resultat|utdata|funnet verdi|nachweis|ergebnis|ausgabe|preuve|résultat",
  references: "references|reference|reference url|reference urls|links|link|see also|more information|further reading|referanser|referanse|lenker|lenke|kilder|les mer|referenser|länk|referencer|referenzen|verweise|références|liens",
  cve: "cve|cves|cve id|cve ids|cve number|cve-id|cve-nummer|cve numbers",
  cwe: "cwe|cwes|cwe id|cwe ids|cwe-id|weakness",
  cvss: "cvss vector|cvss vector string|vector|vector string|cvss string|cvss3 vector|cvss v3 vector|cvss v4 vector|cvssv3|cvss vektor|vektor|cvss|vecteur",
  identifier: "id|identifier|finding id|issue id|vulnerability id|vuln id|rule id|check id|plugin id|test id|key|number|no|no.|nr|nr.|#|reference id|løpenummer|nummer|referansenummer|saksnummer|avviksnummer|kennung|numéro",
};

/** What the words for a severity mean, in the same languages. */
const WORDS: Record<string, string> = {
  critical: "critical|crit|very high|extreme|severe|urgent|blocker|emergency|p1|prio 1|priority 1|sev1|sev 1|kritisk|svært høy|svært alvorlig|meget høy|akutt|haster|kritiskt|akut|sehr hoch|kritisch|critique|très élevé|urgent",
  high: "high|major|important|serious|error|p2|prio 2|priority 2|sev2|sev 2|høy|alvorlig|viktig|hög|allvarlig|høj|vigtig|hoch|schwer|élevé|élevée|haute|majeur",
  medium: "medium|moderate|med|normal|average|warning|warn|p3|prio 3|priority 3|sev3|sev 3|middels|moderat|advarsel|medel|mellan|mellem|mittel|moyen|moyenne|modéré",
  low: "low|minor|trivial|small|p4|prio 4|priority 4|sev4|sev 4|lav|liten|mindre alvorlig|låg|gering|niedrig|faible|mineur",
  info: "info|informational|information|informative|note|notice|none|log|p5|prio 5|priority 5|sev5|sev 5|informasjon|merknad|til orientering|ingen|hinweis|keine",
  leave: "ok|okay|pass|passed|no finding|not applicable|n/a|closed|fixed|resolved|bestått|godkjent|lukket|ikke aktuelt|bestanden",
};
const MEANS = new Map(Object.entries(WORDS).flatMap(([means, words]) => words.split("|").map((w) => [w, means as Outcome] as const)));

/** What a word for a severity usually means, or nothing when that isn't clear. */
export const meaningOf = (word: string): Outcome | undefined => MEANS.get(plain(word).replace(/^\d+\s*[-:.)]\s*|[!.]+$|\s*(?:risk|severity|risiko)$/g, "").replace(/^\((.+)\)$/, "$1"));

/** A number as people write it, with a comma or a point: "7,5", "9.8 (Critical)". */
export function scoreOf(text: string): number | undefined {
  const n = /^\s*(\d{1,2}(?:[.,]\d+)?)(?![\d.,])/.exec(text)?.[1];
  const score = n === undefined ? NaN : Number(n.replace(",", "."));
  return score <= 10 ? score : undefined;
}

/** Scores from 0 to 10, rather than levels such as 1 to 4. */
export function areScores({ list }: Values): boolean {
  const scores = list.filter((v) => v.value).map((v) => (/^\d{1,2}(?:[.,]\d+)?$/.test(v.value) ? scoreOf(v.value) : undefined));
  return scores.length > 0 && scores.every((s) => s !== undefined) && scores.some((s) => !Number.isInteger(s) || s! > 5);
}

export function guessFields(e: Example): Format["fields"] {
  const fields: Partial<Record<Field, Source>> = {};
  const free = new Set(e.names);
  const take = (field: Field, name: string | undefined) => {
    if (!name || fields[field]) return;
    fields[field] = { column: name };
    free.delete(name);
  };
  const holds = (name: string, test: (text: string) => boolean) => {
    const filled = valuesOf(e, name, 20).list.filter((v) => v.value);
    return filled.length > 0 && filled.filter((v) => test(v.value)).length > filled.length / 2;
  };
  // These can be told by what is in them.
  for (const name of free) if (holds(name, (t) => !!vectorOf(t))) take("cvss", name);
  for (const name of free) if (holds(name, (t) => /^CVE-\d{4}-\d{4,}/i.test(t))) take("cve", name);
  for (const name of free) if (holds(name, (t) => /^CWE-\d+/i.test(t))) take("cwe", name);
  const known = Object.fromEntries(FIELDS.map((f) => [f, NAMES[f].split("|")])) as Record<Field, string[]>;
  const right = (field: Field, name: string) => (field === "cwe" ? holds(name, (t) => !!cweOf(t)) : field !== "cvss" && field !== "cve");
  for (const field of FIELDS) {
    const words = known[field];
    take(field, [...free].filter((n) => words.includes(plain(n)) && right(field, n)).sort((a, b) => words.indexOf(plain(a)) - words.indexOf(plain(b)))[0]);
  }
  // "Name of the finding", "Risk (1-5)": one of the words in a longer name.
  for (const field of ["title", "severity", "target", "description", "recommendation", "impact"] as const) {
    const words = known[field].filter((w) => w.length > 3);
    const inside = (n: string) => words.findIndex((w) => ` ${plain(n).replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${w} `));
    take(field, [...free].filter((n) => inside(n) >= 0).sort((a, b) => inside(a) - inside(b))[0]);
  }
  // "Urgency", with "Urgent" and "Minor" in it. "Closed" and "OK" are also in columns that aren't a severity.
  take("severity", [...free].find((n) => {
    const words = valuesOf(e, n, 13).list.filter((v) => v.value);
    const clear = words.filter((v) => (meaningOf(v.value) ?? "leave") !== "leave").length;
    return words.length <= 12 && clear > 0 && clear >= words.length / 2;
  }));
  // The column with the longest sentences is what the tool has to say about it.
  const length = (n: string) => valuesOf(e, n, 20).list.reduce((sum, { value }) => sum + (value.split(" ").length > 5 ? value.length : 0), 0);
  take("description", [...free].filter((n) => length(n) > 60).sort((a, b) => length(b) - length(a))[0]);
  return fields;
}

/** The words of a severity column with what they probably mean. `means` is missing when somebody has to say it. */
export const guessWords = (v: Values): { word: string; means?: Outcome }[] => v.list.map(({ value }) => ({ word: value, means: value ? meaningOf(value) : "leave" }));

/** A name for the format, from the name of the file: "phishing-export_2026-12-01 (3).csv" is "Phishing export". */
export function guessLabel(fileName: string): string {
  const words = fileName.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/\(\d+\)/g, " ").replace(/[_\-.\s]+/g, " ").replace(/\b\d[\d ]*\b/g, " ").replace(/\s+/g, " ").trim();
  return words ? (words[0]!.toUpperCase() + words.slice(1)).slice(0, 60).trim() : "";
}
