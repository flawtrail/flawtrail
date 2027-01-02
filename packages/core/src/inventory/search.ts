// How a list of assets is narrowed down in words: port:443 os:debian* -tag:PCI web. The page has buttons for the same
// filters. In the API, for agents and in the search box it can all be written.

/** What each filter is called when somebody writes it. The first name is the one that is suggested. */
export const SEARCH_WORDS = {
  port: ["port"],
  service: ["service"],
  software: ["software", "product"],
  os: ["os"],
  exposure: ["exposure"],
  tag: ["tag"],
  owner: ["owner", "team"],
  environment: ["environment", "env"],
  system: ["system"],
  hosting: ["provider", "cloud"],
  regions: ["region"],
  country: ["country"],
  asn: ["asn"],
  hostname: ["hostname"],
  finding: ["finding"],
  screenshot: ["screenshot"],
  source: ["source"],
  state: ["state"],
  seen: ["seen"],
  first: ["new"],
  changed: ["changed"],
  expires: ["expires"],
} as const satisfies Record<string, readonly string[]>;
export type SearchFilter = keyof typeof SEARCH_WORDS;
/** Those that take a number of days: 7, 7d, 2w, 3m, 1y. */
export const DAY_FILTERS = ["seen", "first", "changed", "expires"] as const satisfies readonly SearchFilter[];
export type DayFilter = (typeof DAY_FILTERS)[number];
export const isDayFilter = (f: string): f is DayFilter => (DAY_FILTERS as readonly string[]).includes(f);

export interface SearchText {
  /** What isn't a filter. Each of them has to be in a name. */
  words: string[];
  /** And these in none. */
  not: string[];
  /** The values of each filter. One that begins with ! is one that it mustn't have. */
  filters: Partial<Record<SearchFilter, string[]>>;
  /** Fields of an administrator's own, by key. */
  fields: Record<string, string[]>;
  /** Not seen for so many days: -seen:30. */
  stale?: string;
}

const NAMES = new Map<string, SearchFilter>(Object.entries(SEARCH_WORDS).flatMap(([filter, names]) => names.map((n) => [n, filter as SearchFilter] as const)));
/** One word, with what is in quotation marks in one piece: tag:"PCI DSS",Office */
const WORD = /(?:"[^"]*"?|[^\s"])+/g;
const VALUE = /(?:"[^"]*"?|[^,"])+/g;
const bare = (s: string) => s.replaceAll('"', "").trim();
const UNITS = { d: 1, w: 7, m: 30, y: 365 } as const;

/** 7, 7d, 2w, 3m or 1y as a number of days. Null when it is none of them. */
export function daysOf(said: string): number | null {
  const m = /^(\d{1,4})([dwmy])?$/i.exec(said.trim());
  const days = m ? Number(m[1]) * UNITS[(m[2]?.toLowerCase() ?? "d") as keyof typeof UNITS] : 0;
  return days >= 1 && days <= 3650 ? days : null;
}

/** The filter that a word before a colon stands for. `fields`: the keys of fields of an administrator's own. */
export const filterCalled = (name: string, fields: readonly string[] = []): SearchFilter | { field: string } | null => {
  const said = name.toLowerCase();
  const field = fields.find((f) => f.toLowerCase() === said);
  return NAMES.get(said) ?? (field ? { field } : null);
};

/** Reads what somebody wrote. What looks like a filter and isn't one stays a word: an IPv6 address has colons too. */
export function readSearch(text: string, fields: readonly string[] = []): SearchText {
  const out: SearchText = { words: [], not: [], filters: {}, fields: {} };
  for (const [word] of text.matchAll(WORD)) {
    const m = /^(-?)([a-z][\w-]*):(.*)$/is.exec(word);
    const filter = m && filterCalled(m[2]!, fields);
    if (!m || !filter) {
      const no = word.length > 1 && word.startsWith("-");
      const plain = bare(no ? word.slice(1) : word);
      if (plain) (no ? out.not : out.words).push(plain);
      continue;
    }
    const values = [...m[3]!.matchAll(VALUE)].map((v) => bare(v[0])).filter(Boolean);
    // Nothing after the colon yet: they are still writing.
    if (!values.length) continue;
    if (filter === "seen" && m[1]) out.stale = values[0]!;
    else {
      const into = typeof filter === "object" ? (out.fields[filter.field] ??= []) : (out.filters[filter] ??= []);
      for (const v of values) into.push(m[1] ? `!${v}` : v);
    }
  }
  return out;
}

/** What one writes for a filter with these values, so that readSearch reads the same: -tag:"PCI DSS" */
export function writeFilter(name: string, values: readonly string[]): string {
  const said = (v: string) => (/[\s,"]/.test(v) ? `"${v.replaceAll('"', "")}"` : v);
  const [no, yes] = [values.filter((v) => v.startsWith("!")).map((v) => v.slice(1)), values.filter((v) => !v.startsWith("!"))];
  return [yes.length && `${name}:${yes.map(said).join(",")}`, no.length && `-${name}:${no.map(said).join(",")}`].filter(Boolean).join(" ");
}

/** Whether a text has this in it, in capitals or not. A * stands for anything, and then it is the whole text. */
export function likeText(said: string, text: string): boolean {
  const [want, all] = [said.toLowerCase(), text.toLowerCase()];
  if (!want.includes("*")) return all.includes(want);
  const parts = want.split("*");
  const [first, last] = [parts.shift()!, parts.pop()!];
  if (!all.startsWith(first) || !all.endsWith(last) || all.length < first.length + last.length) return false;
  let at = first.length;
  for (const part of parts) {
    const found = all.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return at <= all.length - last.length;
}

/** A port or a range of them, and which transport: 443, 443/udp, 8000-8999. */
export function readPorts(said: string): { from: number; to: number; transport: string | null } | null {
  const m = /^(\d{1,5})(?:-(\d{1,5}))?(?:\/(tcp|udp|sctp))?$/i.exec(said.trim());
  if (!m) return null;
  const [from, to] = [Number(m[1]), Number(m[2] ?? m[1])];
  return from <= to && to <= 65_535 ? { from, to, transport: m[3]?.toLowerCase() ?? null } : null;
}
