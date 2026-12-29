import { BUILTIN_CATALOGUE } from "./builtin-components";
import type { ComponentArg } from "./components";
import { SEVERITIES } from "./security";

// What a built-in component has worked out for whoever draws it: the theme's
// own version of it reads this as `component`, and any template gets it from
// builtin(). Themes that are out there read these names, so nothing here is
// renamed or taken away; new ones can come. packages/renderer/src/components/
// contract.ts fills it in, and a test compares the two.

export type ContractType = "text" | "number" | "yes or no" | "color" | "list" | "object";

export interface Contract {
  type: ContractType;
  description: string;
  /** What it can be, as JSON. */
  example?: string;
  /** Null when there is nothing. */
  orNull?: boolean;
  /** Every text it can be. */
  options?: readonly string[];
  /** What is in an object, or in each item of a list. */
  fields?: Record<string, Contract>;
  /** What each item of a list is, when that isn't an object. */
  items?: Contract;
}

const text = (description: string, example: string, options?: readonly string[]): Contract => ({ type: "text", description, example: JSON.stringify(example), ...(options && { options }) });
const number = (description: string, example: number): Contract => ({ type: "number", description, example: String(example) });
const yes = (description: string, example: boolean): Contract => ({ type: "yes or no", description, example: String(example) });
const color = (description: string, example: string): Contract => ({ type: "color", description, example: JSON.stringify(example) });
const list = (description: string, fields: Record<string, Contract>): Contract => ({ type: "list", description, fields });
const object = (description: string, fields: Record<string, Contract>): Contract => ({ type: "object", description, fields });
const orNull = (c: Contract): Contract => ({ ...c, orNull: true });

/** For one part of a whole: a slice of a ring, or a piece of a bar. */
const slice = (share: string, example: number): Record<string, Contract> => ({
  share: number(`${share}, from 0 to 1`, example),
  from: number("Where that begins when all of them follow each other, from 0 to 1: arc(50, 50, 40, x.from, x.to, 28) is its piece of a ring", 0),
  to: number("Where it ends. The last one ends at 1", example),
});

const TONES = ["primary", "success", "warning", "danger", "muted"] as const;

const severity = (of: string, example: (typeof SEVERITIES)[number], label: string, hex: string): Record<string, Contract> => ({
  severity: text(`The severity of ${of}`, example, SEVERITIES),
  severityLabel: text("The severity in the language of the report", label),
  color: color("The theme's colour for that severity", hex),
  onColor: color("White or near-black, whichever reads better on that colour", "#ffffff"),
});

/** A severity on its own, where a finding has severityLabel beside its own things. */
const rating = (of: string): Record<string, Contract> => {
  const { severityLabel: label, ...own } = severity(of, "critical", "Critical", "#8f1f55");
  return { ...own, label: label! };
};

/** A finding as a component refers to it. findings has the rest of it, by id. */
const finding = (): Record<string, Contract> => ({
  id: text("Its id: findings.find(f => f.id === row.id) has everything about it", "s1"),
  ref: text("Its reference", "F-01"),
  number: number("Its number", 1),
  title: text("Its title", "Invoices of other customers can be read through the API"),
  href: text("Links to where the report has it", "#h-f-01-invoices-of-other-customers"),
  ...severity("the finding", "critical", "Critical", "#8f1f55"),
  cvss: orNull(object("Its CVSS score", { score: number("The base score", 9.1), scoreText: text("The score as the language of the report writes it", "9.1"), vector: text("The vector", "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N"), version: text("The version of CVSS", "3.1") })),
  system: text("The system it is in, or empty", "Customer portal"),
  status: text("Its status, or empty", "open"),
  statusLabel: text("The status in the language of the report", "Open"),
});

const columns = (keys: readonly string[], label: string, width: number): Contract =>
  list("The columns the built-in table has, from the left", {
    key: text("What it shows", keys[0]!, keys),
    label: text("Its heading, in the language of the report", label),
    width: number("Its share of the width, in percent", width),
  });

const target = (value: string): Record<string, Contract> => ({
  kind: text("What it is, in the language of the report", "URL"),
  value: text("The address or name", value),
  system: text("The system it belongs to, or empty", "Customer portal"),
  notes: text("What was written about it", ""),
});

const metric: Record<string, Contract> = {
  label: text("What is measured", "Open findings"),
  value: text("The figure, or – when nothing is filled in", "12"),
  unit: text("The unit, or empty", ""),
  delta: text("How it changed, or empty", "4 fewer than last test"),
  trend: text("Which way it went", "none", ["up", "down", "flat", "none"]),
  arrow: text("An arrow for the trend, or empty", ""),
  good: text("Whether that is good, going by the property Good direction", "neutral", ["good", "bad", "neutral"]),
  color: color("The theme's colour for good, bad or neither", "#5e676d"),
};

const risk: Record<string, Contract> = {
  id: text("Its id, or R1, R2, … when it has none", "R1"),
  title: text("The risk", "Customer data read through the invoice API"),
};
const zone: Record<string, Contract> = {
  likelihood: number("From 1 to 5", 4),
  impact: number("From 1 to 5", 4),
  zone: text("How serious the two are together", "high", ["low", "medium", "high"]),
  color: color("The theme's colour for that", "#a8443a"),
  background: color("The colour of the field, light enough for text", "#e8cecc"),
};

const CONTRACTS: Record<string, Record<string, Contract>> = {
  "severity-summary": {
    figures: list("One for each severity, the most severe first, also when it has no findings", {
      ...rating("these findings"),
      count: number("How many findings have it", 1),
      ...slice("Its share of all of them", 0.25),
    }),
    total: number("How many findings there are", 4),
    bar: yes("Whether the proportion bar is wanted and there is something to show in it", true),
    summary: text("All of it in words, for people who can't see a drawing", "1 critical, 2 high, 1 low"),
  },
  "findings-table": {
    columns: columns(["ref", "title", "severity", "cvss", "system", "status"], "Ref.", 11),
    findings: list("The findings that are included, the most severe first", finding()),
  },
  "attack-path": {
    title: text("Its title", "From a customer account to every invoice"),
    ...severity("the path as a whole", "critical", "Critical", "#8f1f55"),
    outcome: text("What the steps led to", "Every customer's invoices"),
    steps: list("The steps, in order", {
      number: number("Counts from 1", 1),
      title: text("What was done", "Sign in as a customer"),
      text: text("More about it, or empty", ""),
      finding: orNull(object("The finding that made it possible", finding())),
    }),
  },
  "scope-table": {
    columns: columns(["kind", "value", "system", "notes"], "Type", 16),
    inScope: list("What was tested", target("https://portal.example.com")),
    outOfScope: list("What was left out; empty when the property List out-of-scope targets is off", target("https://pay.example.com")),
  },
  "activity-log": {
    columns: columns(["time", "who", "activity", "target", "outcome"], "Time", 13),
    days: list("The days with something in the log", {
      date: text("The day, in the language of the report", "2 November 2026"),
      entries: list("What was run that day", {
        time: text("When, or from when to when", "09:10–09:42"),
        who: text("Who did it, or empty when that isn't wanted", "Kari Nordmann"),
        tool: text("What was run", "nmap"),
        command: text("The command, or empty when that isn't wanted", ""),
        target: text("Against what", "10.20.0.0/24"),
        source: text("The address it came from, or empty when that isn't wanted", "from 203.0.113.10"),
        outcome: text("What came of it", "14 hosts"),
      }),
    }),
    notes: { type: "list", description: "The time zone, and how much more there is in the log", items: text("One sentence", "Times are in UTC.") },
  },
  "severity-scale": {
    columns: columns(["rating", "cvss", "meaning", "timeToFix"], "Rating", 17),
    ratings: list("One for each severity, the most severe first", {
      ...rating("this rating"),
      range: text("The CVSS scores it covers", "9.0–10.0"),
      from: number("The lowest of them", 9),
      to: number("The highest of them", 10),
      meaning: text("What the rating means", "Can be exploited now, with little effort, to take over systems or reach sensitive data at scale."),
      days: orNull(number("The days the owner has to fix it", 7)),
      timeToFix: text("The same in words", "7 days"),
    }),
  },
  metric: {
    ...metric,
    note: text("The note, or empty", ""),
    size: text("The property Size", "md", ["md", "lg"]),
  },
  "metric-row": { metrics: list("The figures, six at most", metric) },
  status: {
    text: text("What it says", "On track"),
    status: text("Which status it is", "on_track", ["on_track", "at_risk", "off_track", "done", "not_started", "paused"]),
    tone: text("What kind of colour it has", "success", TONES),
    color: color("The theme's colour for that", "#3e6b52"),
    variant: text("The property Style", "dot", ["dot", "pill"]),
  },
  progress: {
    label: text("What it is about", "Findings fixed"),
    text: text("How far it is, in words, or empty when that isn't wanted", "64 %"),
    value: number("The value", 64),
    max: number("What the value is measured against", 100),
    share: number("How far it is, from 0 to 1", 0.64),
    targetShare: orNull(number("Where the target is, from 0 to 1", 0.8)),
    tone: text("The property Colour", "primary", TONES),
    color: color("The theme's colour for that", "#1f5a6e"),
    note: text("The note, or empty", ""),
  },
  chart: {
    type: text("The property Type", "column", ["column", "bar", "line", "donut", "gauge"]),
    title: text("The title, or empty", "Findings by test"),
    unit: text("The unit, or empty", ""),
    caption: text("The source note, or empty", ""),
    showValues: yes("Whether the figures are wanted in it", true),
    height: number("In millimetres, when it is as wide as the text", 62),
    series: list("One, or two when the second has a name and a value", {
      name: text("Its name, or empty", "Found"),
      color: color("Its colour, from the theme's chart colours", "#1f5a6e"),
    }),
    points: list("The rows of the table, 40 at most", {
      label: text("The label", "2023"),
      value: orNull(number("The value", 21)),
      value2: orNull(number("The value in the second series", 18)),
      ...slice("Its share of all that is above zero in the first series", 0.344),
      color: color("A colour of its own, for a chart with one part for each row", "#1f5a6e"),
    }),
    total: number("What is above zero in the first series, added up", 61),
    lowest: number("The lowest value in either series, or 0 when all are above", 0),
    highest: number("The highest value in either series, or 0 when all are below", 21),
    max: number("Where the scale of a gauge ends", 100),
  },
  timeline: {
    items: list("The milestones, in order", {
      date: text("The date, in the language of the report when it was one", "2 November 2026"),
      title: text("The milestone", "Testing starts"),
      detail: text("More about it, or empty", ""),
      state: text("How far it is", "done", ["done", "current", "planned"]),
      color: color("The theme's colour for that", "#1f5a6e"),
    }),
  },
  people: {
    columns: number("The property Columns", 2),
    showInitials: yes("Whether the initials are wanted", true),
    people: list("The people, in order", {
      name: text("The name", "Kari Nordmann"),
      initials: text("The first letters of the first and the last name", "KN"),
      role: text("The role, or empty", "Lead tester"),
      organisation: text("The organisation, or empty", ""),
      about: text("The role and the organisation with a comma between", "Lead tester"),
      contact: text("How to get in touch, or empty", ""),
    }),
  },
  "risk-matrix": {
    rows: list("The matrix from the top: likelihood 5 first", {
      likelihood: number("From 5 to 1", 5),
      cells: list("The fields from the left: impact 1 first", { ...zone, likelihood: number("From 1 to 5", 5), impact: number("From 1 to 5", 1), risks: list("The risks in this field", risk) }),
    }),
    risks: list("Every risk, the highest score first", { ...risk, ...zone, score: number("Likelihood times impact", 16), owner: text("Who owns it, or empty", "") }),
    showList: yes("Whether the list beside the matrix is wanted", true),
  },
  "key-takeaways": {
    title: text("The title", "Key takeaways"),
    points: { type: "list", description: "The points, in order", items: text("One point", "Fix the access control flaw in the invoice API first.") },
  },
  quote: {
    text: text("The quotation", "Every finding here was confirmed by hand; none comes from a scanner alone."),
    attribution: text("Who said it, or empty", ""),
    role: text("What they do, or empty", ""),
  },
  "doc-info": {
    rows: list("What is filled in, in order", { label: text("What it is", "Title"), value: text("What it says", "Customer portal") }),
  },
  "revision-history": {
    title: text("The title", "Revision history"),
    columns: columns(["version", "date", "author", "changes"], "Version", 14),
    versions: list("The versions, the oldest first", { version: text("Its number or name", "1"), date: text("When it was issued", "20/11/2026"), author: text("Who issued it", "Kari Nordmann"), changes: text("What was changed", "") }),
  },
  field: {
    key: text("The key of the field", ""),
    label: text("Its name, or empty when there is no such field", ""),
    text: text("What the report shows: the value, or the text for when it is empty", ""),
    filled: yes("Whether the field has a value", false),
  },
  date: {
    text: text("The date as it is written", "20 November 2026"),
    date: orNull(text("The same date for formatDate(), such as 2026-11-20", "2026-11-20")),
  },
};

const KIND: Record<ComponentArg["kind"], ContractType> = { text: "text", textarea: "text", number: "number", boolean: "yes or no", select: "text", color: "text", date: "text", rows: "list", field: "text" };

/** The properties as the tester chose them. Of a number nobody filled in there is none. */
const valuesOf = (args: ComponentArg[]): Contract =>
  object("The properties as they were chosen, by key", Object.fromEntries(
    args.map((a): [string, Contract] => [a.key, {
      type: KIND[a.kind],
      description: `The property ${a.label}${a.help ? `. ${a.help}` : ""}`,
      ...(a.kind !== "rows" && a.default !== undefined && { example: JSON.stringify(a.default) }),
      ...(a.kind === "select" && { options: a.options?.map((o) => o.value) }),
      ...(a.kind === "rows" && { fields: Object.fromEntries((a.columns ?? []).map((c): [string, Contract] => [c.key, { type: c.kind === "number" ? "number" : "text", description: `The column ${c.label}`, ...(c.kind === "number" && { orNull: true }) }])) }),
    }]),
  ));

/** What `component` holds in the theme's own version of a built-in component, or null for one that can't have one. */
export function componentShape(name: string): Record<string, Contract> | null {
  const own = Object.hasOwn(CONTRACTS, name) ? CONTRACTS[name]! : null;
  return own && { ...own, values: valuesOf(BUILTIN_CATALOGUE.find((c) => c.name === name)!.args) };
}

export interface ContractEntry {
  /** As a template writes it: component.figures[].share. */
  path: string;
  /** Such as "number" or "text or null". */
  type: string;
  description: string;
  /** As JSON; empty for lists and objects. */
  example: string;
  options?: readonly string[];
}

/** The same as a list, a line for each thing: for the documentation and for editors. Empty for a component without one. */
export function componentContract(name: string): ContractEntry[] {
  const out: ContractEntry[] = [];
  const add = (path: string, c: Contract) => {
    out.push({ path, type: c.orNull ? `${c.type} or null` : c.type, description: c.description, example: c.example ?? "", ...(c.options && { options: c.options }) });
    if (c.items) add(`${path}[]`, c.items);
    if (c.fields) addAll(c.type === "list" ? `${path}[]` : path, c.fields);
  };
  const addAll = (path: string, fields: Record<string, Contract>) => Object.entries(fields).forEach(([key, c]) => add(`${path}.${key}`, c));
  addAll("component", componentShape(name) ?? {});
  return out;
}
