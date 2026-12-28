import type { Flawtrail, ToolRequest } from "@flawtrail/plugin-kit";
import type { Listed, PlatformId, Programme, Rating, Stand } from "./platform.ts";
import type { Payment, Severity } from "./words.ts";

// What the plugin keeps, and with what. Everything about a report is stored
// with its finding, so it goes where the finding goes and only people who can
// open the finding see it.

/** With a finding, as "report": what the platform says, as of the last look. */
export interface Report {
  platform: PlatformId;
  /** "" when it was submitted by hand and nobody knows its number yet. */
  id: string;
  href: string;
  handedIn: { at: string; /** "" when only the platform knows. */ by: string };
  word: string;
  stand: Stand;
  /** Somebody here said where it stands. It counts until the platform says something new. */
  byHand?: ByHand;
  /** Before 1.5.0 only a duplicate could be: what the platform called it then. */
  duplicate?: string;
  rating: Rating | null;
  paid: Payment[];
  closed: string;
  /** The last thing somebody there wrote, and when we last wrote. */
  theirs: { at: string; from: string; text: string } | null;
  /** The start of the newest one that somebody pasted here, and up to when it is all that they wrote. */
  pasted?: { at: string; from: string; text: string; until: string };
  ours: string;
  /** From when on Flawtrail has followed it. What they wrote before is old news. */
  since: string;
  stamp: string;
  /** Up to where their messages are in the discussion. */
  synced: string;
}
export interface ByHand {
  word: string;
  stand: Stand;
  /** What the platform called it then, or "" where Flawtrail can't ask it. */
  over: string;
  by: string;
  at: string;
  why: string;
}
/** With a finding, as "pasted:<key>": what they wrote, where the platform keeps the text to itself. */
export interface Pasted {
  /** When they wrote it, as far as that is known. */
  at: string;
  text: string;
  by: string;
  pasted: string;
}
/** With a finding, as "ours": what the platform doesn't know, or not yet. */
export interface Ours {
  /** When somebody last sent an answer from here. */
  answered?: string;
  /** Messages up to here need no answer. */
  seen?: string;
}
/** With a finding, as "checks", the newest first. */
export interface Check {
  at: string;
  by: string;
  works: boolean;
  note: string;
}
/** With a finding, as "form": what an agent filled in for the platform. */
export interface Form {
  at: string;
  by: string;
  title?: string;
  text?: string;
  impact?: string;
  severity?: Severity;
  weakness?: string;
  asset?: string;
  /** What was still missing then. Also kept by itself, as "missing", for the lists. */
  missing: string[];
}
/** With a finding, as "draft": its report is begun on the platform, and not submitted. */
export interface Begun {
  platform: PlatformId;
  id: string;
  href: string;
}
export const UNTILS = { now: "Now", seen: "When they have seen it", fixed: "When it is fixed" } as const;
export type Until = keyof typeof UNTILS;
/** With a finding or an engagement, as "todo:<id>": something only somebody here can do. */
export interface Todo {
  what: string;
  why: string;
  by: string;
  at: string;
  /** What was left behind there waits for this. null for anything else. */
  until: Until | null;
  /** Kept a while after it was done, so that it can be put back. */
  done?: string;
}

/** A platform that has no word for it lets people say so. */
export const DUPLICATE = { word: "Duplicate", stand: "closed" } as const;
export const byHandOf = (report: Pick<Report, "byHand" | "duplicate"> | null): ByHand | undefined => report?.byHand ?? (report?.duplicate === undefined ? undefined : { ...DUPLICATE, over: report.duplicate, by: "", at: "", why: "" });

export interface Row {
  finding: { id: string; title: string; severity: Severity; state: string | null; engagement: { id: string; code: string } };
  programme: Programme;
  report: Report | null;
  begun: Begun | null;
  ours: Ours;
  checks: Check[];
  form: Pick<Form, "missing"> | null;
  /** What agents wrote that waits for a yes. */
  asked: ToolRequest[];
}
export interface TodoRow extends Todo {
  id: string;
  finding: string | null;
  engagement: string;
  programme: Programme;
  /** Where the report it belongs to stands. */
  report: Report | null;
}
export interface Unfiled {
  programme: Programme;
  /** Reports on the platform that no finding here belongs to. */
  reports: Pick<Listed, "id" | "title" | "word" | "stand" | "rating" | "href" | "stamp">[];
}
export interface Kept {
  rows: Row[];
  todos: TodoRow[];
  programmes: { engagement: string; programme: Programme }[];
  unfiled: { engagement: string; name: string; platform: PlatformId; count: number }[];
  /** Programmes with another scope than before, that nobody has looked at yet. */
  scopes: { engagement: string; programme: Programme; news: Rescoped }[];
}

/** Ones the team threw out, or that were never real, aren't submitted. */
const GONE = ["dismissed", "false_positive"];
export const isGone = (f: { state: string | null; status: string | null }): boolean => GONE.includes(f.state ?? "") || GONE.includes(f.status ?? "");
const HISTORY = 50;
/** Engagements read at the same time. */
const AT_ONCE = 8;

/** Runs these a few at a time. */
export async function inTurn<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(run))));
  return out;
}

/** With an engagement, as "apart": somebody said that it belongs to no programme. */
export const programmeOf = (flawtrail: Flawtrail, engagement: string) => flawtrail.storage.get<Programme>("programme", { engagement });
/** What happens by itself in an engagement. With it, as "auto" and "accept": who turned that on, and when. The scope follows unless there is a "noScope". */
export interface Ways {
  /** Its new reports come in automatically. */
  auto: boolean;
  /** Findings that were submitted don't wait in triage. */
  accept: boolean;
  /** Its scope is the one of the programme, and follows it. */
  scope: boolean;
}
export async function waysOf(flawtrail: Flawtrail, engagement: string): Promise<Ways> {
  const [auto, accept, noScope] = await Promise.all(["auto", "accept", "noScope"].map((key) => flawtrail.storage.get(key, { engagement })));
  return { auto: !!auto, accept: !!accept, scope: !noScope };
}
/** With an engagement, as "scoped": whose scope it has. */
export interface Scoped {
  /** "hackerone:kelpie-pay" */
  programme: string;
  /** When the platform was last asked. */
  at: string;
  /** Why there was nothing to bring then, in words for people. */
  problem: string;
}
/** With an engagement, as "rescoped": how the programme changed its scope since somebody looked. */
export const RESCOPED = "rescoped";
export interface Rescoped {
  at: string;
  /** Out of scope now. */
  out: string[];
  /** Was in scope, and isn't mentioned any more. */
  gone: string[];
  /** In scope now. */
  fresh: string[];
  /** Others that didn't fit. */
  more: number;
  /** Kept a while after somebody looked, so that it can be put back. */
  seen?: string;
}

/** Everything whoever is looking may see: the engagements that belong to a programme, their findings and what is known about each. */
export async function readKept(flawtrail: Flawtrail, only: { engagement?: string } = {}): Promise<Kept> {
  const at = only.engagement ? { engagement: only.engagement } : undefined;
  const programmes = (await flawtrail.storage.list<Programme>("programme", at)).flatMap((p) => (p.engagement ? [{ engagement: p.engagement, programme: p.value }] : []));
  if (!programmes.length) return { rows: [], todos: [], programmes, unfiled: [], scopes: [] };
  const [reports, begun, ours, checks, forms, todos, unfiled, rescoped, asked, findings] = await Promise.all([
    byFinding<Report>(flawtrail, "report"),
    byFinding<Begun>(flawtrail, "draft"),
    byFinding<Ours>(flawtrail, "ours"),
    byFinding<Check[]>(flawtrail, "checks"),
    byFinding<{ missing: string[] }>(flawtrail, "missing"),
    flawtrail.storage.list<Todo>("todo:"),
    flawtrail.storage.list<Unfiled>("unfiled", at),
    flawtrail.storage.list<Rescoped>(RESCOPED, at),
    flawtrail.requests.list({ state: ["waiting"] }),
    inTurn(programmes, async ({ engagement, programme }) => (await findingsOf(flawtrail, engagement)).map((f) => ({ f, programme }))),
  ]);
  const rows = findings.flat().map(({ f, programme }): Row => ({
    finding: { id: f.id, title: f.title, severity: f.severity, state: f.state, engagement: { id: f.engagement.id, code: f.engagement.code } },
    programme,
    report: reports.get(f.id) ?? null,
    begun: begun.get(f.id) ?? null,
    ours: ours.get(f.id) ?? {},
    checks: checks.get(f.id) ?? [],
    form: forms.get(f.id) ?? null,
    asked: asked.filter((a) => a.finding === f.id),
  }));
  const byId = new Map(rows.map((r) => [r.finding.id, r]));
  const programmeAt = new Map(programmes.map((p) => [p.engagement, p.programme]));
  return {
    rows,
    todos: todos.flatMap(({ key, value, finding, engagement }): TodoRow[] => {
      if (value.done) return [];
      const row = finding ? byId.get(finding) : undefined;
      const where = row?.finding.engagement.id ?? engagement;
      const programme = where && programmeAt.get(where);
      return where && programme ? [{ ...value, id: key.slice("todo:".length), finding, engagement: where, programme, report: row?.report ?? null }] : [];
    }),
    programmes,
    unfiled: unfiled.flatMap(({ value, engagement }) => (engagement && value.reports.length ? [{ engagement, name: programmeAt.get(engagement)?.name ?? value.programme.name, platform: value.programme.platform, count: value.reports.length }] : [])),
    scopes: rescoped.flatMap(({ value, engagement }) => {
      const programme = engagement && programmeAt.get(engagement);
      return programme && !value.seen ? [{ engagement, programme, news: value }] : [];
    }),
  };
}

async function byFinding<T>(flawtrail: Flawtrail, key: string): Promise<Map<string, T>> {
  const all = await flawtrail.storage.list<T>(key);
  return new Map(all.flatMap((s) => (s.finding ? [[s.finding, s.value] as const] : [])));
}

export async function findingsOf(flawtrail: Flawtrail, engagementId: string) {
  const found = [];
  let after: string | undefined;
  do {
    const page = await flawtrail.findings.list({ engagementId, limit: 200, after });
    found.push(...page.items.filter((f) => !isGone(f)));
    after = page.next ?? undefined;
  } while (after);
  return found;
}

/** One finding, or null when its engagement has no programme. */
export async function readRow(flawtrail: Flawtrail, id: string): Promise<(Row & { form: Form | null }) | null> {
  const f = await flawtrail.findings.get(id);
  const programme = await programmeOf(flawtrail, f.engagement.id);
  if (!programme) return null;
  const at = { finding: id };
  const [report, begun, ours, checks, form, asked] = await Promise.all([
    flawtrail.storage.get<Report>("report", at),
    flawtrail.storage.get<Begun>("draft", at),
    flawtrail.storage.get<Ours>("ours", at),
    flawtrail.storage.get<Check[]>("checks", at),
    flawtrail.storage.get<Form>("form", at),
    flawtrail.requests.list({ finding: id, state: ["waiting"] }),
  ]);
  return { finding: { id, title: f.title, severity: f.severity, state: f.state, engagement: { id: f.engagement.id, code: f.engagement.code } }, programme, report, begun, ours: ours ?? {}, checks: checks ?? [], form, asked };
}

/** Nobody tests there any more. */
export const isOver = ({ status }: { status: string }): boolean => ["closed", "cancelled"].includes(status);
export const NO_PROGRAMME = "This engagement isn't connected to a programme yet. Use bounty_connect_programme.";
/** The same, for what only makes sense with a programme. */
export async function rowOf(flawtrail: Flawtrail, finding: string) {
  const row = await readRow(flawtrail, finding);
  if (!row) throw new Error("Its engagement isn't connected to a bug bounty programme yet. Connect it first, with Bug bounty programme on the engagement (bounty_connect_programme).");
  return row;
}
export const who = (flawtrail: Flawtrail): string => flawtrail.person?.name ?? flawtrail.organisation;

export async function addCheck(flawtrail: Flawtrail, finding: string, check: Check): Promise<void> {
  const checks = (await flawtrail.storage.get<Check[]>("checks", { finding })) ?? [];
  await flawtrail.storage.set("checks", [check, ...checks].sort((a, b) => b.at.localeCompare(a.at)).slice(0, HISTORY), { finding });
}
type At = { finding: string } | { engagement: string };
/** The same thing twice is one. */
export async function addTodo(flawtrail: Flawtrail, todo: Todo, at: At): Promise<void> {
  await flawtrail.storage.set(`todo:${flawtrail.sha256(JSON.stringify([todo.what, at])).slice(0, 12)}`, todo, at);
}

const MONTH_SECONDS = 30 * 86_400;
/** Puts something from "Waiting for you" away, or back. Says whether it was there. */
export async function settle(flawtrail: Flawtrail, item: string, done: boolean): Promise<boolean> {
  const now = new Date().toISOString();
  const [kind, id] = item.split(":", 2) as [string, string | undefined];
  if (kind === "read" && id) {
    const at = { finding: id };
    const [known, report] = await Promise.all([flawtrail.storage.get<Ours>("ours", at), flawtrail.storage.get<Report>("report", at)]);
    const { seen: _, ...ours } = known ?? {};
    await flawtrail.storage.set("ours", { ...ours, ...(done && { seen: report?.theirs?.at ?? now }) } satisfies Ours, at);
    return true;
  }
  if (kind === "scope" && id) {
    if (flawtrail.person?.agent) throw new Error("Only a person can take this off the list, so that they hear about it.");
    const at = { engagement: id };
    const known = await flawtrail.storage.get<Rescoped>(RESCOPED, at);
    if (!known) return false;
    const { seen: _, ...news } = known;
    await flawtrail.storage.set(RESCOPED, { ...news, ...(done && { seen: now }) } satisfies Rescoped, { ...at, ...(done && { ttl: MONTH_SECONDS }) });
    return true;
  }
  const found = kind === "todo" && id ? (await flawtrail.storage.list<Todo>(`todo:${id}`)).find((t) => t.key === item) : undefined;
  if (!found) return false;
  const at = { finding: found.finding ?? undefined, engagement: found.engagement ?? undefined };
  const { done: _, ...todo } = found.value;
  if (done) await flawtrail.storage.set(item, { ...todo, done: now } satisfies Todo, { ...at, ttl: MONTH_SECONDS });
  else await flawtrail.storage.set(item, todo, at);
  return true;
}
