import { byHandOf, type Check, type Kept, type Report, type Rescoped, type Row, type TodoRow } from "./kept.ts";
import { isOpen, isUntold, placed, placeOf, PLATFORMS } from "./platform.ts";
import { ago, days, daysBetween, quote, sentences } from "./words.ts";

// Whose turn it is, and what to do about it. Only thinking: everything it needs
// is given to it, so it can be read and tested by itself.

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
export type Kind = "send" | "answer" | "broken" | "fix" | "handIn" | "triage" | "read" | "ask" | "remove" | "check" | "stop" | "scope";

/** One thing that waits for somebody here. */
export interface Item {
  id: string;
  kind: Kind;
  title: string;
  text: string;
  finding: string | null;
  engagement: string;
  /** What the button says, and what it opens: a tool's window, what an agent asked for, a page, or nothing but "done". */
  button: string;
  opens: { tool: string } | { request: string } | { page: string } | null;
  /** For one that can also be put away. */
  putAway?: string;
  /** They wrote something, and only their page has it. */
  untold?: boolean;
}

export interface Choice {
  /** Days after which an open report has to be tried again. */
  checkAfter: number;
  now: string;
}
/** How long the platform gets to show an answer that was sent from here. */
const ARRIVES_MS = 2 * 3_600_000;
/** A fix that nobody checked for this long isn't asked about any more. */
const FIX_DAYS = 90;
export const DAYS_BETWEEN_CHECKS = 14;

const names = (r: Row) => r.programme.name;
const lastCheck = (r: Pick<Row, "checks">): Check | undefined => r.checks[0];
/** Somebody saw it work after they closed it as fixed. */
export const brokenFix = (r: Pick<Row, "report" | "checks">): Check | null => {
  const check = lastCheck(r);
  return r.report?.stand === "resolved" && check?.works && check.at > r.report.closed ? check : null;
};
/** An answer from here counts until the platform has had time to show it. From then on the platform knows best, where it can. */
function answeredAt(r: Row, now: string): string {
  const { answered = "" } = r.ours;
  const fresh = r.programme.platform === "other" || !!askedByHand(r) || Date.parse(now) - Date.parse(answered) < ARRIVES_MS;
  return [r.report?.ours ?? "", fresh ? answered : ""].sort().at(-1)!;
}
/** When somebody here said that they wait for an answer. */
const askedByHand = ({ report }: Row): string => {
  const set = byHandOf(report);
  return set?.stand === "asked" ? set.at : "";
};
export const answered = (r: Row, now: string): boolean => {
  const at = answeredAt(r, now);
  return !!at && at > (r.report?.theirs?.at ?? "") && at > askedByHand(r);
};
const waitsForAnswer = (r: Row, now: string) => r.report?.stand === "asked" && !answered(r, now);
const unread = (r: Row, now: string) => {
  const { theirs, pasted, since = "" } = r.report ?? {};
  // From before Flawtrail followed the report it isn't news, unless somebody pasted it now.
  return !!theirs && (theirs.at > since || (pasted?.at === theirs.at && pasted.until > since)) && theirs.at > (r.ours.seen ?? "") && !answered(r, now) ? theirs : null;
};
/** What follows "wrote": the text, or that only the platform has it. */
export const wroteLine = ({ theirs, platform }: Report, before = " ", longest?: number): string => (!theirs ? "" : isUntold(theirs.text) ? ` on ${PLATFORMS[platform]}, which doesn’t give the text to other programs.` : `${before}${quote(theirs.text, longest)}`);
/** Ready to go: QA said so, or its form is complete. In triage somebody has to accept it first. */
const isReady = (r: Row) => !r.report && r.finding.state !== "triage" && (r.finding.state === "ready" || (!!r.form && !r.form.missing.length));
const sinceCheck = (r: Row, now: string) => daysBetween(lastCheck(r)?.at ?? r.report!.handedIn.at, now);

function itemsOf(r: Row, { now, checkAfter }: Choice): Item[] {
  const { finding: f, report } = r;
  const base = { finding: f.id, engagement: f.engagement.id };
  const title = quote(f.title, 90);
  const items: Item[] = [];
  for (const a of r.asked) {
    if (a.tool === "hand_in" && !report) items.push({ ...base, id: a.id, kind: "send", title: `Submit ${title}`, text: `Ready for ${placed(r.programme)}. ${a.askedBy} filled in their form.`, button: "Review and submit", opens: { request: a.id } });
    if (a.tool === "reply") items.push({ ...base, id: a.id, kind: "send", title: `Answer ${names(r)}`, text: `${report?.theirs ? `They wrote${wroteLine(report)} ` : `About ${title}. `}${a.askedBy} wrote an answer. Nothing is sent until you approve it.`, button: "Review and send", opens: { request: a.id } });
  }
  const written = r.asked.some((a) => a.tool === "reply");
  const wrote = unread(r, now);
  const broken = brokenFix(r);
  if (!report) {
    if (isReady(r) && !r.asked.some((a) => a.tool === "hand_in")) items.push({ ...base, id: `handIn:${f.id}`, kind: "handIn", title: `Submit ${title}`, text: `Ready for ${placed(r.programme)}.${r.form?.missing.length ? ` Still missing: ${r.form.missing[0]}` : ""}`, button: "Review and submit", opens: { tool: "hand_in" } });
    return items;
  }
  if (waitsForAnswer(r, now)) {
    if (!written) items.push({ ...base, id: `answer:${f.id}`, kind: "answer", title: `Answer ${names(r)}`, text: `About ${title}. ${report.theirs ? `They wrote${wroteLine(report)}` : `They wait for something from you. Read it on ${placeOf(r.programme)}.`}`, button: "Write an answer", opens: { tool: "reply" }, untold: !report.theirs || isUntold(report.theirs.text) });
  } else if (broken && !written && answeredAt(r, now) < broken.at) {
    items.push({ ...base, id: `broken:${f.id}`, kind: "broken", title: `Tell ${names(r)} that the fix doesn’t work`, text: `${title} still worked ${ago(broken.at, now)}, after they closed it as resolved.`, button: "Write to the programme", opens: { tool: "reply" } });
  } else if (wrote && !written) {
    const read = { ...base, id: `read:${f.id}`, kind: "read" as const, title: `Read what ${names(r)} wrote`, putAway: "No answer needed" };
    items.push(isUntold(wrote.text) ? { ...read, text: `About ${title}. They wrote${wroteLine(report)}`, button: "Paste what they wrote", opens: { tool: "record_report" }, untold: true } : { ...read, text: `About ${title}${wroteLine(report, ": ")}`, button: "Write an answer", opens: { tool: "reply" } });
  }
  const fixChecked = (lastCheck(r)?.at ?? "") > (report.closed || report.theirs?.at || report.handedIn.at);
  if (report.stand === "retest" && !fixChecked) items.push({ ...base, id: `fix:${f.id}`, kind: "fix", title: `Check the fix of ${title}`, text: `${names(r)} asks you to.`, button: "Record a check", opens: { tool: "record_check" } });
  else if (report.stand === "resolved" && report.closed && !fixChecked && daysBetween(report.closed, now) <= FIX_DAYS) items.push({ ...base, id: `fix:${f.id}`, kind: "fix", title: `Check the fix of ${title}`, text: `${names(r)} closed it as resolved ${ago(report.closed, now)}.`, button: "Record a check", opens: { tool: "record_check" } });
  else if (isOpen(report.stand) && sinceCheck(r, now) >= checkAfter && lastCheck(r)?.works !== false) {
    const check = lastCheck(r);
    const seen = check ? `Last seen working ${ago(check.at, now)}` : `Submitted ${ago(report.handedIn.at, now)} and not tried again since`;
    items.push({ ...base, id: `check:${f.id}`, kind: "check", title: `Check ${title} again`, text: `${seen}${report.stand === "new" ? `, and ${names(r)} hasn’t decided about it yet` : ""}.`, button: "Record a check", opens: { tool: "record_check" } });
  }
  return items;
}

const met = ({ until, report }: TodoRow): boolean => !until || until === "now" || (!!report && (until === "seen" ? report.stand !== "new" : !isOpen(report.stand)));
/** What was left behind waits until they have seen it, or fixed it. */
function itemOf(t: TodoRow): Item | null {
  if (!met(t)) return null;
  const base = { id: `todo:${t.id}`, finding: t.finding, engagement: t.engagement, opens: null };
  const name = t.programme.name;
  if (t.until) return { ...base, kind: "remove", title: `Remove ${t.what} at ${name}`, text: t.until === "seen" ? "They have seen the report, so this can be removed now." : t.until === "fixed" ? "They are done with the report, so this can be removed now." : t.why || "It was left there while testing.", button: "Mark as removed" };
  return { ...base, kind: "ask", title: t.what, text: [t.why, t.by && `${t.by} asks for this, for ${name}.`].filter(Boolean).join(" "), button: "Mark as done" };
}

export const triagePage = (engagement: string): string => `/engagements/${engagement}/triage`;
/** One line for each engagement, however many findings wait there. */
function triageOf(rows: Row[]): Item[] {
  const waiting = Map.groupBy(rows.filter((r) => r.finding.state === "triage"), (r) => r.finding.engagement.id);
  return [...waiting].map(([engagement, found]) => ({
    id: `triage:${engagement}`,
    kind: "triage",
    title: found.length === 1 ? `A finding for ${names(found[0]!)} waits in triage` : `${found.length} findings for ${names(found[0]!)} wait in triage`,
    text: `${found.length === 1 ? quote(found[0]!.finding.title, 90) : `${found.slice(0, 2).map((r) => quote(r.finding.title, 60)).join(" and ")}${found.length > 2 ? ` and ${found.length - 2} more` : ""}`}. Accept what is right, and dismiss the rest.`,
    finding: null,
    engagement,
    button: "Open triage",
    opens: { page: triagePage(engagement) },
  }));
}

const NAMED = 3;
const some = (targets: string[]) => (targets.length > NAMED + 1 ? `${targets.slice(0, NAMED).join(", ")} and ${targets.length - NAMED} more` : targets.join(", "));
/** What a programme changed about its scope. What nobody may test any more comes first. */
export const scopeNews = ({ out, gone, fresh, more }: Rescoped): string =>
  `${sentences(!!out.length && `Out of scope now: ${some(out)}`, !!gone.length && `Not in the scope any more: ${some(gone)}`, !!fresh.length && `New in scope: ${some(fresh)}`, !!more && `${more} more changed`)}.`;
export const scopePage = (engagement: string): string => `/engagements/${engagement}/scope`;
const scopeItems = (scopes: Kept["scopes"]): Item[] =>
  scopes.map(({ engagement, programme: { name }, news }) => {
    const stop = !!(news.out.length || news.gone.length);
    return { id: `scope:${engagement}`, kind: stop ? "stop" : "scope", title: stop ? `${name} took targets out of scope` : `${name} has new targets in scope`, text: `${scopeNews(news)}${stop ? " Don’t test what is out any more." : ""}`, finding: null, engagement, button: "Open the scope", opens: { page: scopePage(engagement) }, putAway: "Got it" };
  });

const ORDER: Kind[] = ["stop", "send", "answer", "broken", "fix", "handIn", "triage", "read", "ask", "remove", "scope", "check"];

/** Everything that waits, the most pressing first. */
export function turn(kept: Pick<Kept, "rows" | "todos" | "scopes">, choice: Choice): Item[] {
  const items = [...scopeItems(kept.scopes), ...kept.rows.flatMap((r) => itemsOf(r, choice)), ...triageOf(kept.rows), ...kept.todos.flatMap((t) => itemOf(t) ?? [])];
  return items.map((item, i) => ({ item, i })).sort((a, b) => ORDER.indexOf(a.item.kind) - ORDER.indexOf(b.item.kind) || a.i - b.i).map(({ item }) => item);
}

/** More than this many of the same kind would push away everything else. */
const ALIKE = 3;
const FOLDED: Partial<Record<Kind, (n: number) => Pick<Item, "title" | "text">>> = {
  check: (n) => ({ title: `Check ${n} reports again`, text: "Nobody has tried them for a while. Check that they still work." }),
  triage: (n) => ({ title: `Findings wait in triage in ${n} engagements`, text: "Accept what is right, and dismiss the rest." }),
};
/** For people: many alike become one line, with the rest in it. */
export function fold(items: Item[]): (Item & { rest?: Item[] })[] {
  return items.flatMap((item) => {
    const said = FOLDED[item.kind];
    const alike = said ? items.filter((i) => i.kind === item.kind) : [];
    if (alike.length <= ALIKE) return item;
    return item === alike[0] ? { ...item, ...said!(alike.length), id: `all:${item.kind}`, finding: null, engagement: "", button: "Show them", opens: null, rest: alike } : [];
  });
}

/** "Set by Aisha R. Bugcrowd still says New", or "" for what the platform says itself. */
export function setBy(report: Report | null): string {
  const set = byHandOf(report);
  return set?.over ? sentences(set.by && `Set by ${set.by}`, `${PLATFORMS[report!.platform]} still says ${set.over}`) : "";
}

/** A finding that isn't submitted yet, by where it is in Flawtrail. */
const DRAFTS: Record<string, string> = { triage: "In triage", in_review: "In review", changes_requested: "Changes requested" };

/** Where a report stands, and the line under it. */
export function standing(r: Row, choice: Choice): { word: string; tone: Tone; line: string; lineTone: Tone; mine: boolean } {
  const { report } = r;
  const { now } = choice;
  if (!report) return isReady(r) ? { word: "Ready", tone: "info", line: "Waiting for you", lineTone: "warning", mine: true } : { word: DRAFTS[r.finding.state ?? ""] ?? "Draft", tone: "neutral", line: r.begun ? `Only a draft on ${PLATFORMS[r.begun.platform]}` : "Not submitted", lineTone: "neutral", mine: false };
  const { word, stand } = report;
  const at = (tone: Tone, line: string, lineTone: Tone = "neutral", mine = false) => ({ word, tone, line, lineTone, mine });
  if (waitsForAnswer(r, now)) return at("warning", "Waiting for you", "warning", true);
  if (brokenFix(r)) return at("danger", "The fix doesn’t work", "danger", true);
  if (stand === "resolved") {
    const check = lastCheck(r);
    if (check && check.at > report.closed) return at("success", "The fix works", "success");
    return report.closed && daysBetween(report.closed, now) <= FIX_DAYS ? at("success", "Fix not checked", "warning", true) : at("success", "Closed");
  }
  if (stand === "closed") return at("neutral", setBy(report) || "Closed");
  if (stand === "retest") return at("warning", "Waiting for you", "warning", true);
  const since = theirTurnSince(report, r.ours.answered);
  return at(stand === "accepted" ? "success" : "info", since ? `Waiting for them, ${days(daysBetween(since, now))}`.replace(", 0 days", " since today") : "Waiting for them");
}
/** Since we last did something. */
const theirTurnSince = (report: Report, answered = ""): string => [report.handedIn.at, report.ours, answered].sort().at(-1) ?? "";

/** What the last check showed, and whether that needs a look. */
export function checked(r: Row, choice: Choice): { text: string; tone: Tone } {
  const check = lastCheck(r);
  if (!check) return { text: "", tone: "neutral" };
  const when = ago(check.at, choice.now);
  if (!check.works) return { text: `No longer works, ${when}`, tone: r.report && isOpen(r.report.stand) ? "warning" : "success" };
  const old = !!r.report && isOpen(r.report.stand) && sinceCheck(r, choice.now) >= choice.checkAfter;
  return { text: `Still works, ${when}`, tone: brokenFix(r) ? "danger" : old ? "warning" : "neutral" };
}

/** Their rating, when it says something we don't: another severity, or another scale. */
export const theySay = (r: Row): string => (r.report?.rating && (r.report.rating.severity !== r.finding.severity || r.programme.platform === "bugcrowd") ? `They rated it ${r.report.rating.word}` : "");
