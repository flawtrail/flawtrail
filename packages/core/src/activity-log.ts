import { readCsv } from "./finding-tools/csv";
import { withoutSecrets } from "./secrets";
import { timeIn } from "./zoned-time";

// The activity log of an engagement: who did what, from where, against what and
// when. It answers "was that you?" when a customer sees an alert, and can be an
// appendix of the report. People write in it by hand, agents and tools through the
// API, and what was logged elsewhere comes in as CSV.

/** How long the texts of an entry can be. */
export const LOG_TEXT = { tool: 100, command: 4000, source: 200, target: 500, account: 200, description: 2000, output: 10_000, outcome: 200 } as const;
export type LogText = keyof typeof LOG_TEXT;
export const LOG_TEXTS = Object.keys(LOG_TEXT) as LogText[];
export const LOG_TAGS_MAX = 20;
export const LOG_TAG_LENGTH = 40;
/** Entries in one call, in one file and in one engagement. */
export const LOG_CALL_MAX = 200;
export const LOG_FILE_MAX = 5000;
export const LOG_MAX = 20_000;
export const LOG_FILE_CHARS = 5 * 1024 * 1024;
/** Clocks don't agree to the second. More than this ahead of ours is a mistake. */
export const LOG_AHEAD_MS = 5 * 60_000;
/** How long something without an end may still have been going on, when somebody asks about a moment. */
export const LOG_OPEN_HOURS = 8;

// Colours that a terminal shows, and what no text has.
const NOT_TEXT = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
/** What a terminal wrote, as text. */
export const plainOutput = (s: string): string => s.replace(/\r\n?/g, "\n").replace(NOT_TEXT, "");

/** Those that have several lines. */
const LONG = new Set<LogText>(["command", "description", "output"]);
/** A text as an entry keeps it. */
export const logText = (field: LogText, s: string): string => (LONG.has(field) ? plainOutput(s).trim() : plainOutput(s).replace(/\s+/g, " ").trim());

export type LogTexts = Record<LogText, string>;
export interface LogRow extends LogTexts {
  startedAt: Date;
  endedAt: Date | null;
  tags: string[];
}
export interface LogFileRow extends LogRow {
  /** Who did it, as the file says. */
  who: string;
  /** A finding by its number, such as F-03. */
  finding: string;
}

/** The texts of an entry that can hold a password or a token. */
const HOLD = ["command", "output", "description", "account"] as const;
export type LogHolding = Pick<LogTexts, (typeof HOLD)[number]>;
/** Those texts without what looks like one, and what that was. */
export function cleanEntry(e: Partial<LogTexts>): { texts: LogHolding; found: string[] } {
  const parts = HOLD.map((k) => [k, withoutSecrets(e[k] ?? "")] as const);
  return { texts: Object.fromEntries(parts.map(([k, p]) => [k, p.text])) as LogHolding, found: [...new Set(parts.flatMap(([, p]) => p.found))] };
}
/** What an entry says that looks like a password or a token, each once. */
export const secretsIn = (e: Partial<LogTexts>): string[] => cleanEntry(e).found;

// ---------------------------------------------------------------------------
// CSV, both ways

/** The columns of an export. A file with these names comes in as it went out. */
export const LOG_COLUMNS = ["start", "end", "who", "tool", "command", "source", "target", "account", "description", "output", "outcome", "tags", "finding"] as const;
type Column = (typeof LOG_COLUMNS)[number] | "date" | "time" | "endtime";

/** What other tools and people call them. */
const CALLED: Record<Column, string> = {
  start: "start|start time|start date|started|started at|starttime|timestamp|datetime|date time|date/time|when|starttid|tidspunkt",
  end: "end|end date|ended|ended at|stop|stopped|finish|finished|finished at|sluttid|end timestamp",
  date: "date|day|dato",
  time: "time|clock|tid|klokkeslett",
  endtime: "end time|endtime|stop time",
  who: "who|operator|operator name|tester|person|by|author|name|analyst|hvem|utfører",
  tool: "tool|program|software|verktøy",
  command: "command|cmd|command line|commandline|action|activity|kommando|aktivitet",
  source: "source|source ip|src|src ip|source host|source address|from|attacker ip|attack host|origin|kilde",
  target: "target|targets|destination|destination ip|destination host|dest|dest ip|dst|dst ip|target host|target ip|host|url|asset|mål",
  account: "account|user|username|user context|credentials used|as|run as|konto|bruker",
  description: "description|comment|comments|note|notes|details|beskrivelse|kommentar|merknad",
  output: "output|response|raw output|svar",
  outcome: "outcome|result|results|status|success|resultat|utfall",
  tags: "tags|tag|labels|technique|mitre|stikkord",
  finding: "finding|finding id|finding ref|funn",
};
const COLUMN = new Map((Object.entries(CALLED) as [Column, string][]).flatMap(([c, names]) => names.split("|").map((n) => [n, c] as const)));

export interface LogFile {
  rows: LogFileRow[];
  /** Which column of the file became which field. */
  columns: { field: string; from: string }[];
  /** Columns that have no place here. */
  ignored: string[];
  /** Rows that can't be used, by their number in the file, and why. */
  problems: { row: number; why: string }[];
  /** Some texts are longer than an entry holds, and were cut. */
  cut: number;
  /** Rows with what looks like a password or a token. */
  secrets: number;
  /** There were more rows than one file may have. */
  more: boolean;
  /** Dates such as 04/12/2026 where either number could be the day. */
  unsure: boolean;
}

const DAY_FIRST = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?=$|[\s,T])/;
const pad = (n: number) => String(n).padStart(2, "0");

/** 2:05 PM → 14:05:00. Null when it is no time. */
function clockTime(s: string): string | null {
  const m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2})(?:[.,]\d+)?)?\s*([ap])?\.?(?:m\.?)?$/i.exec(s.trim());
  if (!m) return null;
  const half = m[4]?.toLowerCase();
  const h = Number(m[1]);
  if (half && (h < 1 || h > 12)) return null;
  return `${pad(half ? (h % 12) + (half === "p" ? 12 : 0) : h)}:${m[2]}:${m[3] ?? "00"}`;
}

/** A moment as people and tools write one. `zone` is for those that don't say. */
function moment(text: string, zone: string, monthFirst: boolean): Date | null {
  const s = text.trim();
  // Seconds or milliseconds since 1970.
  if (/^\d{10}(?:\.\d+)?$/.test(s)) return new Date(Number(s) * 1000);
  if (/^\d{13}$/.test(s)) return new Date(Number(s));
  const iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:[.,]\d+)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})$/i.exec(s);
  if (iso) {
    const offset = /^[+-]/.test(iso[5]!) ? iso[5]!.replace(/^(.{3}):?/, "$1:") : "Z";
    const at = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}${offset}`);
    return Number.isNaN(at.getTime()) ? null : at;
  }
  const other = DAY_FIRST.exec(s);
  const day = other ? `${other[3]}-${pad(Number(other[monthFirst ? 1 : 2]))}-${pad(Number(other[monthFirst ? 2 : 1]))}` : /^\d{4}-\d{2}-\d{2}(?=$|[\sT])/.exec(s)?.[0];
  if (!day) return null;
  const rest = s.slice(other ? other[0].length : 10).replace(/^[\s,T]+/, "");
  const time = rest ? clockTime(rest) : "00:00:00";
  return time ? (timeIn(zone, `${day}T${time}`)?.at ?? null) : null;
}

/** An apostrophe that an export puts before what a spreadsheet would run as a formula. */
const unguarded = (s: string) => s.replace(/^'(?=[=+\-@\t\r])/, "");

/** Reads a log that was kept elsewhere. `zone`: where the clock was, for times that don't say. `now`: nothing starts later. */
export function readLogFile(text: string, zone: string, now: Date): LogFile {
  const [head = [], ...lines] = readCsv(text, LOG_FILE_MAX + 1);
  const file: LogFile = { rows: [], columns: [], ignored: [], problems: [], cut: 0, secrets: 0, more: lines.length > LOG_FILE_MAX, unsure: false };
  const at = new Map<Column, number>();
  const names = head.map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, " ").replace(/ ?\((?:utc|local|iso)\)$/, ""));
  names.forEach((n, i) => {
    let column = COLUMN.get(n);
    // "End time" is all there is of the end, unless another column has the day.
    if (column === "endtime" && !names.some((x) => COLUMN.get(x) === "date")) column = "end";
    if (column && !at.has(column)) at.set(column, i);
    else if (n) file.ignored.push(head[i]!.trim().slice(0, 60));
  });
  // One column called Time or Date can hold both.
  const alone = !at.has("start") ? (at.has("date") && !at.has("time") ? "date" : at.has("time") && !at.has("date") ? "time" : null) : null;
  if (alone) {
    at.set("start", at.get(alone)!);
    at.delete(alone);
  }
  const FIELD: Record<Column, string> = { start: "Start", end: "End", date: "Start", time: "Start", endtime: "End", who: "Who", tool: "Tool", command: "Command", source: "Source", target: "Target", account: "Account", description: "Description", output: "Output", outcome: "Outcome", tags: "Tags", finding: "Finding" };
  file.columns = [...at].sort((a, b) => a[1] - b[1]).map(([c, i]) => ({ field: FIELD[c], from: head[i]!.trim().slice(0, 60) }));
  if (!at.has("start") && !at.has("date")) {
    file.problems.push({ row: 1, why: "No column has the time. Name one of the columns Start." });
    return file;
  }

  const body = lines.slice(0, LOG_FILE_MAX);
  // Whether 04/12 is in April or December, the rest of the file may say.
  const days = body.map((l) => DAY_FIRST.exec((l[at.get("start") ?? at.get("date")!] ?? "").trim())).filter((m) => m !== null);
  const monthFirst = days.some((m) => Number(m[2]) > 12) && !days.some((m) => Number(m[1]) > 12);
  file.unsure = days.some((m) => m[0].includes("/")) && !days.some((m) => Number(m[1]) > 12 || Number(m[2]) > 12);

  body.forEach((line, i) => {
    const row = i + 2;
    const cell = (c: Column) => unguarded((line[at.get(c) ?? -1] ?? "").trim());
    const no = (why: string) => void file.problems.push({ row, why });
    const when = at.has("start") ? cell("start") : `${cell("date")} ${cell("time")}`.trim();
    if (!when) return no("The time is missing.");
    const startedAt = moment(when, zone, monthFirst);
    if (!startedAt) return no(`“${when.slice(0, 40)}” isn't a time.`);
    if (startedAt.getTime() > now.getTime() + LOG_AHEAD_MS) return no("It starts in the future.");
    if (startedAt.getUTCFullYear() < 2000) return no("It starts before the year 2000.");
    const until = cell("end") || (cell("endtime") && at.has("date") ? `${cell("date")} ${cell("endtime")}` : "");
    const endedAt = until ? moment(until, zone, monthFirst) : null;
    if (until && !endedAt) return no(`“${until.slice(0, 40)}” isn't a time.`);
    if (endedAt && endedAt < startedAt) return no("It ends before it starts.");
    const texts = {} as LogTexts;
    for (const k of LOG_TEXTS) {
      const whole = logText(k, cell(k));
      if (whole.length > LOG_TEXT[k]) file.cut++;
      texts[k] = whole.length > LOG_TEXT[k] ? `${whole.slice(0, LOG_TEXT[k] - 1)}…` : whole;
    }
    if (!texts.tool && !texts.command && !texts.description && !texts.target) return no("It has no tool, command, target or description.");
    if (secretsIn(texts).length) file.secrets++;
    const tags = [...new Set(cell("tags").split(/[,;]/).map((t) => t.trim().slice(0, LOG_TAG_LENGTH)).filter(Boolean))].slice(0, LOG_TAGS_MAX);
    file.rows.push({ ...texts, startedAt, endedAt, tags, who: plainOutput(cell("who")).slice(0, 120), finding: cell("finding").slice(0, 40) });
  });
  return file;
}

// ---------------------------------------------------------------------------
// "Was this us?"

export interface LogAnswer {
  verdict: "yes" | "other" | "maybe" | "working" | "nothing";
  title: string;
  text: string;
}

/**
 * What the log says about a moment. `during`: entries in the time around it.
 * `matching`: those about the address that was asked for, or null when none was.
 * `open`: started in the hours before, without an end. It never says more than the log knows.
 */
export function answerFrom(o: { during: number; matching: number | null; open: number; minutes: number }): LogAnswer {
  const entries = (n: number) => (n === 1 ? "One entry" : `${n} entries`);
  const within = `within ${o.minutes} minutes of that time`;
  const ask = "The log only has what was recorded, so ask the team before you rule it out.";
  if (o.matching) return { verdict: "yes", title: "Yes, this looks like us", text: `${entries(o.matching)} about that address ${within}.` };
  if (o.matching === null && o.during) return { verdict: "working", title: "Our team was active then", text: `${entries(o.during)} ${within}. Compare ${o.during === 1 ? "it" : "them"} with what the customer saw.` };
  if (o.open) return { verdict: "maybe", title: "Maybe", text: `${o.during ? `Nothing about that address ${within}` : `No entries ${within}`}, but ${o.open === 1 ? "one entry" : `${o.open} entries`} started in the ${LOG_OPEN_HOURS} hours before and ${o.open === 1 ? "has" : "have"} no end time. ${o.open === 1 ? "It" : "They"} may still have been running.` };
  if (o.during) return { verdict: "other", title: "Our team was active then, but not on that address", text: `${entries(o.during)} ${within}, none about that address. ${ask}` };
  return { verdict: "nothing", title: "No activity logged then", text: `Nothing was logged ${within}. ${ask}` };
}
