import type { FindingSummary, Flawtrail } from "@flawtrail/plugin-kit";
import { inboxItems, needsTriage, openReport, openToWrite, personOf, triages } from "./access.ts";
import { deliver, note as addNote, takeBack, write } from "./answer.ts";
import { type Day, today, updateBy } from "./dates.ts";
import { addressOf, received } from "./desk.ts";
import { removeReport, without } from "./fetch.ts";
import { allProblems, allReports, alone, type Attached, dropProblem, type Fetched, hasGap, inOrder, type Kept, lastOfTheirs, lastRead, loadFetched, loadReport, loadTexts, type Problem, ruleOf, saveReport } from "./kept.ts";
import { loadLive, promises } from "./page.ts";
import { type Change, isBox, isDay, isId, plain, type Report, SEVERITIES, type Severity, STEPS, type Step } from "./protocol.ts";
import { answered, fixBy, isOpen, type Known, nextBy, type Numbers, numbers, severityOf, similar, standing, type Tone, type Turn, turnOf } from "./turn.ts";

// What the screen about reports asks for, and what people do there.

export interface Row {
  box: string;
  number: string;
  title: string;
  who: string;
  arrived: string;
  theirs: Kept["bad"];
  ours: { severity: Severity; score?: number } | null;
  by: Day | null;
  late: boolean;
  open: boolean;
  word: string;
  tone: Tone;
  finding: { ref: string; url: string } | null;
}
export interface Overview {
  address: string;
  turns: Turn[];
  rows: Row[];
  numbers: Numbers;
  /** Null for people who neither triage nor manage plugins. */
  fetched: (Fetched & { problems: Problem[] }) | null;
  triage: boolean;
  manage: boolean;
}

/** Everything that whoever looks may open. */
async function known(f: Flawtrail): Promise<Known[]> {
  const everything = triages(f);
  const [all, items] = await Promise.all([allReports(f), inboxItems(f)]);
  const ids = [...items.values()].flatMap((i) => i.finding ?? []);
  const findings = new Map<string, FindingSummary>();
  for (let i = 0; i < ids.length; i += 200) for (const x of (await f.findings.list({ ids: ids.slice(i, i + 200), limit: 200 })).items) if (x.state !== null) findings.set(x.id, x);
  return all.flatMap((kept): Known[] => {
    const item = items.get(kept.box) ?? null;
    const finding = findings.get(item?.finding ?? "") ?? null;
    return everything || finding ? [{ kept, item, finding }] : [];
  });
}
/** What we told them, or else what the finding says. */
function oursOf(f: Flawtrail, x: Known): Row["ours"] {
  const severity = severityOf(x);
  const score = x.kept.told.severity ? x.kept.told.vector && f.cvss(x.kept.told.vector)?.score : x.finding?.cvss?.score;
  return severity && { severity, ...(typeof score === "number" && { score }) };
}
async function turns(f: Flawtrail, all: Known[]): Promise<Turn[]> {
  const p = await promises(f);
  const day = today();
  return all.flatMap((x) => turnOf(x, p, day) ?? []).toSorted((a, b) => a.rank - b.rank);
}
export const count = async (f: Flawtrail): Promise<number> => (await turns(f, await known(f))).length;

export async function overview(f: Flawtrail): Promise<Overview> {
  const { managesPlugins } = personOf(f);
  const canTriage = triages(f);
  const [all, p] = await Promise.all([known(f), promises(f)]);
  const waits = await turns(f, all);
  const day = today();
  const rows = all
    .toSorted((a, b) => (a.kept.arrived < b.kept.arrived ? 1 : -1))
    .slice(0, 2000)
    .map((x): Row => {
      const { kept: k, finding } = x;
      const by = nextBy(x, p)?.day ?? null;
      return { box: k.box, number: k.number, title: k.title, who: k.who, arrived: k.arrived, theirs: k.bad, ours: oursOf(f, x), by, late: !!by && by < day, open: isOpen(k), ...standing(x), finding: finding && { ref: finding.ref ?? "In triage", url: `/findings/${finding.id}` } };
    });
  return { address: addressOf(f), turns: waits, rows, numbers: numbers(all, waits), fetched: canTriage || managesPlugins ? { ...(await loadFetched(f)), problems: canTriage ? (await allProblems(f)).filter((x) => !x.tries || x.tries > 2) : [] } : null, triage: canTriage, manage: managesPlugins };
}

// ── One report ──

export interface Entry {
  id: string;
  side: "them" | "us" | "note";
  at: string;
  /** Who wrote it. For ours, the person here, also when the reporter only sees the company. */
  by: string;
  text: string;
  /** What we told them changed. */
  told: { step?: Step; severity?: Severity; score?: number; why?: string; next?: string; publish?: string } | null;
  credit: { name: string | null; link: string } | null;
  files: Attached[];
  /** What Flawtrail couldn't keep is still on the page's server. */
  left: boolean;
  /** Why ours hasn't arrived. */
  waits: string;
  /** It can be taken back. */
  refused: boolean;
}
export interface Shown {
  box: string;
  number: string;
  title: string;
  where: string;
  /** What the page says about that place. */
  scope: { asset: string; inside: boolean } | null;
  who: string;
  email: string;
  language: string;
  arrived: string;
  how: string;
  asked: { question: string; answer: string }[];
  files: Attached[];
  left: boolean;
  entries: Entry[];
  /** How many older messages there are that didn't fit here. */
  older: number;
  /** Which one of theirs is the last here. What is written now is an answer to that, whatever comes in meanwhile. */
  last: number;
  theirs: Kept["bad"];
  /** What we told them, or else what the finding says. `said`: they know. */
  ours: { severity: Severity; vector?: string; score?: number; said: boolean } | null;
  told: Kept["told"];
  word: string;
  tone: Tone;
  turn: Turn | null;
  open: boolean;
  answered: boolean;
  by: { day: Day; why: "first" | "next" } | null;
  fixBy: Day | null;
  /** When the page promises that they hear from us again, if somebody writes today. */
  usualNext: Day | null;
  item: { id: string; state: "waiting" | "accepted" | "dismissed" } | null;
  finding: { id: string; ref: string; title: string; status: string | null; severity: string; cvss: { vector: string; score: number } | null } | null;
  similar: { box: string; number: string; title: string; word: string }[];
  same: { box: string; number: string } | null;
  credit: Kept["credit"] | null;
  /** The server kept something from us. */
  gap: boolean;
  writes: boolean;
  triage: boolean;
}

const box = (input: unknown): string => {
  const b = (input as { box?: unknown } | null)?.box;
  if (!isBox(b)) throw new Error("Which report?");
  return b;
};
const wordsOf = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v).filter((x) => typeof x === "string").join(" ") : "");
/** The line of the page's scope that names the same host or app. */
function inScope(where: string, page: Record<string, unknown> | null): Shown["scope"] {
  const place = where.toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#\s].*$/, "").replace(/:\d+$/, "");
  if (!place || !Array.isArray(page?.scope)) return null;
  for (const line of page.scope as { asset?: unknown; "in scope"?: unknown }[]) {
    const asset = wordsOf(line?.asset);
    const names = asset.toLowerCase().match(/(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}/g) ?? [];
    if (names.some((n) => (n.startsWith("*.") ? place.endsWith(n.slice(1)) : n === place)) || asset.toLowerCase() === where.toLowerCase()) return { asset, inside: line["in scope"] !== false };
  }
  return null;
}
/** Texts of one conversation can be more than an answer may have. `most` is what they can be, as JSON. */
export async function read(f: Flawtrail, input: unknown, most = 1_200_000): Promise<Shown> {
  const access = await openReport(f, box(input));
  const k = await loadReport(f, box(input));
  if (!k) throw new Error("This report has been deleted.");
  const { item, finding, writes } = access;
  const x: Known = { kept: k, item, finding };
  const [texts, p, live] = await Promise.all([loadTexts(f, k), promises(f), loadLive(f)]);
  const canTriage = triages(f);
  // Other reports are for the people who may see all of them.
  const all = canTriage ? await allReports(f) : [];
  let room = most;
  const fits = (text: string): string => {
    const length = JSON.stringify(text).length;
    const part = length <= room ? text : `${text.slice(0, Math.max(0, Math.floor((room * text.length) / length))).toWellFormed()}\n\n(The rest is too long to show here.)`;
    room -= Math.min(length, Math.max(0, room)) + 300;
    return part;
  };
  const first = k.lines.find((l) => l.kind === "report");
  const report = first && (texts.get(first.id) as (Report & { files?: Attached[] }) | undefined);
  const how = fits(report?.how ?? "");
  const asked = (report?.asked ?? []).map((a) => ({ question: a.question, answer: fits(a.answer) }));
  const said = inOrder(k).filter((l) => l.kind !== "report");
  // The newest first, because an old one is what can be missed.
  const entries = said
    .toReversed()
    .flatMap((l): Entry[] => {
      if (room <= 0) return [];
      const t = texts.get(l.id);
      const told = t?.kind === "state" ? t : null;
      const files = t?.files ?? [];
      room -= files.length && JSON.stringify(files).length;
      return [{
        id: l.id,
        side: l.side,
        at: l.at,
        by: l.by ?? k.who,
        text: t ? fits(t.kind === "message" || t.kind === "note" ? t.text : (told?.reason ?? "")) : "This message is missing here.",
        told: told && { ...(told.step && { step: told.step }), ...(told.score && { severity: told.score.severity, why: told.score.why, ...(told.score.score !== undefined && { score: told.score.score }) }), ...(told.next && { next: told.next }), ...(told.publish && { publish: told.publish }) },
        credit: t?.kind === "credit" ? { name: t.name, link: t.link } : null,
        files,
        left: !!l.left,
        waits: l.waits ?? "",
        refused: !!l.refused,
      }];
    })
    .toReversed();
  const told = k.told.severity ? { severity: k.told.severity, ...(k.told.vector && { vector: k.told.vector, score: f.cvss(k.told.vector)?.score }), said: true } : null;
  const ours = severityOf(x);
  const same = k.same ? await loadReport(f, k.same) : null;
  return {
    box: k.box,
    number: k.number,
    title: k.title,
    where: k.where,
    scope: inScope(k.where, live),
    who: k.who,
    email: k.email,
    language: k.language,
    arrived: k.arrived,
    how,
    asked,
    files: report?.files ?? [],
    left: !!first?.left,
    entries,
    older: said.length - entries.length,
    last: lastOfTheirs(k),
    theirs: k.bad,
    ours: told ?? (ours && { severity: ours, ...(finding?.cvss ?? {}), said: false }),
    told: k.told,
    ...standing(x),
    turn: turnOf(x, p, today()),
    open: isOpen(k),
    answered: answered(k),
    by: nextBy(x, p),
    fixBy: fixBy(x, p),
    usualNext: updateBy(p, today()),
    item: item && { id: item.id, state: item.state },
    finding: finding && { id: finding.id, ref: finding.ref ?? "In triage", title: finding.title, status: finding.status, severity: finding.severity, cvss: finding.cvss },
    similar: similar(k, all).map((o) => ({ box: o.box, number: o.number, title: o.title, word: standing({ kept: o, item: null, finding: null }).word })),
    same: same && canTriage ? { box: same.box, number: same.number } : null,
    credit: k.credit ?? null,
    gap: hasGap(k),
    writes,
    triage: canTriage,
  };
}

/** What the form sends. All of it can be left out, but not all at once. */
export interface Reply {
  box: string;
  text?: string;
  step?: Step;
  /** Why it is closed. The reporter reads it. */
  reason?: string;
  /** The box of the report that it repeats. */
  same?: string;
  severity?: Severity;
  /** Decides the severity, when it is there. */
  vector?: string;
  why?: string;
  next?: string;
  publish?: string;
  /** The last thing they wrote that was on the screen, as `last` in Shown. */
  read?: number;
  /** The same for each attempt to send the same thing. */
  once?: string;
}
/** Which message of theirs somebody has read. Without a number, only what was answered before. */
const readUpTo = (k: Kept, v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : lastRead(k));
const some = (v: unknown, most: number, what: string): string => {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") throw new Error(`${what} isn't text.`);
  const text = plain(v).trim();
  if (text.length > most) throw new Error(`${what} can be ${most} characters.`);
  return text;
};
const day = (v: unknown, what: string): string => {
  if (!v) return "";
  if (!isDay(v)) throw new Error(`${what} isn't a date.`);
  return v;
};

/** What is new in it, for the reporter. */
export function changeOf(f: Flawtrail, k: Kept, input: Partial<Reply>): Change {
  const { step, severity } = input;
  if (step && !STEPS.includes(step)) throw new Error("That isn't a status.");
  if (severity && !SEVERITIES.includes(severity)) throw new Error("That isn't a severity.");
  const reason = some(input.reason, 1000, "The reason");
  const vector = some(input.vector, 300, "The vector");
  const scored = vector ? f.cvss(vector) : null;
  if (vector && !scored) throw new Error("That isn't a whole CVSS vector. Use version 3.1 or 4.0, with every base value.");
  if (scored?.severity === "info") throw new Error("This vector says that there is no impact. Close the report instead, or choose other values.");
  const now = scored ? (scored.severity as Severity) : severity;
  const why = some(input.why, 300, "The explanation");
  const next = day(input.next, "The next reply");
  const publish = day(input.publish, "The day they may publish it");
  if (step === "closed" && step !== k.told.step && !reason && !some(input.text, 100_000, "The text")) throw new Error("Say why you're closing it. The reporter reads it.");
  if (next && next !== k.told.next && next < today()) throw new Error("The next reply can't be in the past.");
  // The first reply also says that somebody has read it.
  const to = step ?? (answered(k) || k.told.step ? undefined : "read");
  return {
    ...(to && to !== k.told.step && { step: to }),
    ...(reason && step === "closed" && { reason }),
    ...(now && (now !== k.told.severity || (scored?.vector ?? "") !== (k.told.vector ?? "")) && { score: { severity: now, ...(scored && { score: scored.score, vector: scored.vector }), why } }),
    ...(next && next !== k.told.next && step !== "closed" && step !== "fixed" && { next }),
    ...(publish && publish !== k.told.publish && { publish }),
  };
}
/** Only the company, or the person too. */
export const senderOf = (f: Flawtrail) => (f.settings.sender === "team" ? "" : personOf(f).name.slice(0, 120));

/** `before`: the same was written already, so nothing new went out. */
export async function reply(f: Flawtrail, input: Partial<Reply>): Promise<{ sent: boolean; before: boolean }> {
  const which = box(input);
  const { item } = await openToWrite(f, which);
  const text = some(input.text, 100_000, "The text");
  const once = some(input.once, 64, "The mark");
  const { same } = input;
  if (same && (!isBox(same) || same === which || !(await loadReport(f, same)))) throw new Error("The other report doesn't exist.");
  const { now, before } = await alone(f, which, async (k) => {
    // Somebody who got no answer presses the button again. What they wrote may be here all the same.
    const before = !!once && k.lines.some((l) => l.once === once);
    const change = before ? {} : changeOf(f, k, input);
    if (!before && !text && !Object.keys(change).length) throw new Error("There is nothing to send yet.");
    if (!text && Object.keys(change).join() === "step" && change.step === "read") throw new Error("Write something, or choose what has changed.");
    const now = before ? await deliver(f, k) : await write(f, k, { from: senderOf(f), by: personOf(f).name, text, change, read: readUpTo(k, input.read), once });
    if (same && now.same !== same) await saveReport(f, { ...now, same });
    return { now, before };
  });
  if (input.step === "closed" && item?.state === "waiting" && personOf(f).canTriage) await f.inbox.dismiss(ruleOf(which), some(input.reason, 1000, "The reason") || "Closed in Letterbox.");
  return { sent: !now.lines.some((l) => l.waits), before };
}

export async function note(f: Flawtrail, input: unknown): Promise<void> {
  const which = box(input);
  await openToWrite(f, which);
  const text = some((input as { text?: unknown }).text, 20_000, "The note");
  if (!text) throw new Error("Write something first.");
  await alone(f, which, (k) => addNote(f, k, personOf(f).name, text));
}
/** What they wrote needs no reply. What came after `read` may. */
export async function handled(f: Flawtrail, input: unknown): Promise<void> {
  const which = box(input);
  await openToWrite(f, which);
  await alone(f, which, (k) => saveReport(f, { ...k, handled: Math.min(lastOfTheirs(k), readUpTo(k, (input as { read?: unknown }).read)) }));
}
export async function dontSend(f: Flawtrail, input: unknown): Promise<void> {
  const which = box(input);
  await openToWrite(f, which);
  await alone(f, which, (k) => takeBack(f, k, String((input as { id?: unknown }).id)));
}
export async function remove(f: Flawtrail, input: unknown): Promise<void> {
  needsTriage(f);
  await alone(f, box(input), (k) => removeReport(f, k));
}

// ── Messages that couldn't be taken in ──

/** Looks at them again, such as after somebody added an older key. */
export async function tryAgain(f: Flawtrail, input: unknown): Promise<void> {
  needsTriage(f);
  const which = box(input);
  for (const p of await allProblems(f)) if (p.box === which) await dropProblem(f, p);
  await f.schedules.start("fetch");
}
/** Deletes one from the page's server, unread. */
export async function discard(f: Flawtrail, input: unknown): Promise<void> {
  needsTriage(f);
  const which = box(input);
  const { id } = input as { id?: unknown };
  if (!isId(id)) throw new Error("Which message?");
  await received(f, { box: which, id });
  await dropProblem(f, { box: which, id });
  // One that is here, except for a file that didn't fit.
  if (await loadReport(f, which)) await alone(f, which, (k) => saveReport(f, without(k, (left) => left === id)));
}
