import type { Flawtrail } from "@flawtrail/plugin-kit";
import { readable } from "../../shared/src/bounty.ts";
import { line } from "../../shared/src/text.ts";
import { blank, ONCE, platformOf, refresh, theirsOf } from "./collect.ts";
import { type ByHand, byHandOf, DUPLICATE, type Ours, type Pasted, type Report, rowOf, who } from "./kept.ts";
import { type Details, isOpen, nameOfReport, placeOf, type Programme, type Stand } from "./platform.ts";
import { type Choice, setBy, standing, turn } from "./turn.ts";
import { date, DAY, lines } from "./words.ts";

// What somebody here knows about a report and the platform doesn't tell: its
// number, where it really stands, what they wrote, and what they paid.

interface Status {
  word: string;
  stand: Stand;
  /** One of the few that say what to do next. Platforms have their own words for the same. */
  wide?: boolean;
}
const STATUSES: Record<string, Status> = Object.fromEntries(
  (
    [
      { word: "New", stand: "new", wide: true },
      { word: "Asked for more", stand: "asked", wide: true },
      { word: "Accepted", stand: "accepted", wide: true },
      { word: "Resolved", stand: "resolved", wide: true },
      { word: "Closed", stand: "closed", wide: true },
      DUPLICATE,
      { word: "Not applicable", stand: "closed" },
      { word: "Informational", stand: "closed" },
      { word: "Not reproducible", stand: "closed" },
      { word: "Out of scope", stand: "closed" },
    ] satisfies Status[]
  ).map((s) => [s.word, s]),
);
/** The choice that is filled in for where it stands now. */
const chosenFor = (report: Report | null): string | undefined => {
  if (!report) return undefined;
  const all = Object.values(STATUSES);
  return (all.find((s) => s.word === report.word) ?? all.find((s) => s.wide && s.stand === report.stand))?.word;
};
const sameAs = (s: Status, theirs: { word: string; stand?: Stand }) => !!theirs.word && (s.word === theirs.word || (!!s.wide && s.stand === theirs.stand));

// ── What they wrote ──

/** Shorter ones come back in other messages: "Thanks!". */
const LONG_ENOUGH = 40;
/** A page says "2 days ago" now, and "3 days ago" tomorrow. */
const WHEN = /\b(?:(?:about|almost|over|less than) )?(?:\d+|an?|one) (?:second|minute|hour|day|week|month|year)s? ago\b|\b(?:just now|today|yesterday)\b/g;
const bare = (text: string) => text.toLowerCase().replace(WHEN, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const bareLines = (text: string) => text.split("\n").map(bare).filter(Boolean);
/** Where these lines are in the others, one after another. */
const findIn = (all: string[], wanted: string[]) => all.findIndex((_, i) => wanted.every((w, n) => all[i + n] === w));

/** Without the parts that are saved already: people paste the whole conversation again to add one answer. */
export function onlyNew(text: string, saved: string[]): string {
  const mine = bareLines(text);
  if (!mine.length) return "";
  const known = saved.map(bareLines);
  if (known.some((k) => k.join() === mine.join() || (mine.join(" ").length >= LONG_ENOUGH && findIn(k, mine) >= 0))) return "";
  const left = text.split("\n").map((raw) => ({ raw, bare: bare(raw) }));
  for (const k of known.sort((a, b) => b.length - a.length)) {
    if (k.join(" ").length < LONG_ENOUGH) continue;
    const filled = left.flatMap((l, i) => (l.bare ? [i] : []));
    const at = findIn(filled.map((i) => left[i]!.bare), k);
    if (at >= 0) left.splice(filled[at]!, filled[at + k.length - 1]! - filled[at]! + 1);
  }
  return left.some((l) => l.bare) ? left.map((l) => l.raw).join("\n").trim() : "";
}

/** The most the discussion takes as one comment. */
const COMMENT = 9_500;
function inParts(text: string): string[] {
  const parts: string[] = [];
  let left = text;
  while (left.length > COMMENT) {
    const end = left.lastIndexOf("\n", COMMENT);
    const part = left.slice(0, end > COMMENT / 2 ? end : COMMENT).toWellFormed();
    parts.push(part);
    left = left.slice(part.length).trimStart();
  }
  return [...parts, left].filter(Boolean);
}

export const pastedOf = (flawtrail: Flawtrail, finding: string): Promise<{ key: string; value: Pasted }[]> => flawtrail.storage.list<Pasted>("pasted:", { finding });

/** Keeps what they wrote with the finding and its discussion. null when all of it is there already. */
async function savePasted(flawtrail: Flawtrail, finding: string, programme: Programme, o: { text: string; on?: string; now: string; messages: Details["messages"]; before: Report["pasted"]; thread: string }): Promise<{ newest: NonNullable<Report["pasted"]>; at: string } | null> {
  const { on = "", now, messages, before } = o;
  const today = now.slice(0, 10);
  // Where the day has begun already, it is tomorrow here.
  if (on > new Date(Date.parse(now) + DAY).toISOString().slice(0, 10)) throw new Error("The day they wrote it is still to come. Leave it out for today.");
  // The platform may tell that somebody wrote, and when. That is this one then.
  const theirs = messages.filter((m) => !m.ours && m.personal && m.at.startsWith(on)).at(-1)?.at ?? "";
  const ours = messages.filter((m) => m.ours).at(-1)?.at ?? "";
  // "Any news?" can come twice. Only at the same time it is the same one.
  const saved = (await pastedOf(flawtrail, finding)).map((p) => p.value).filter((p) => bare(p.text).length >= LONG_ENOUGH || (on ? p.at.startsWith(on) : p.at >= theirs));
  const text = onlyNew(o.text, saved.map((p) => p.text));
  if (!text) return null;

  const at = on ? theirs || (on >= today ? now : `${on}T12:00:00.000Z`) : theirs > ours && theirs > (before?.at ?? "") ? theirs : now;
  const by = who(flawtrail);
  // The same one when this is tried again after an error.
  const key = `pasted:${flawtrail.sha256(`${at === now ? "" : at}\n${bare(text)}`).slice(0, 16)}`;
  // Right after the comment that says that they wrote. Who pasted it stands above the text, where nothing in the text can say something else.
  const from = `${line(programme.name, 40)}, pasted by ${line(by, 30)} on ${date(now, now)}`;
  for (const [i, part] of inParts(readable(text)).entries()) await flawtrail.comments.add(finding, part, { visibility: "internal", thread: o.thread, key: i ? `${key}:${i + 1}` : key, from, at: new Date(Date.parse(at) + 1 + i).toISOString() });
  await flawtrail.storage.set(key, { at, text, by, pasted: now } satisfies Pasted, { finding });
  const mine = { at, from: programme.name, text: text.slice(0, 1_000).toWellFormed(), until: on && on < today ? `${on}T23:59:59.999Z` : now };
  return { newest: before && before.at > at ? before : mine, at };
}

// ── The report ──

export interface Recorded {
  finding: string;
  report?: string;
  stands?: string;
  why?: string;
  wrote?: string;
  wroteOn?: string;
  paid?: number;
  currency?: string;
}

export async function recordReport(flawtrail: Flawtrail, input: Recorded, choice: Choice) {
  const { finding } = input;
  const row = await rowOf(flawtrail, finding);
  const { programme } = row;
  const { now } = choice;
  const agent = !!flawtrail.person?.agent;
  const report: Report = { ...(row.report ?? { ...blank(programme.platform), since: now, handedIn: { at: now, by: who(flawtrail) } }) };
  const currency = (input.currency || "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Write the currency with three letters, like USD.");
  if (input.paid !== undefined && input.paid !== report.paid.reduce((all, p) => all + p.amount, 0)) report.paid = input.paid ? [{ amount: input.paid, currency, at: now }] : [];

  const name = (input.report ?? "").trim();
  const id = name.replace(/[?#].*$/, "").split("/").filter(Boolean).at(-1)?.replace(/^#/, "") || report.id;
  const platform = await platformOf(flawtrail, programme.platform);
  const wrote = lines(input.wrote);
  if (wrote && platform?.tellsAll) throw new Error(`${placeOf(programme)} gives Flawtrail the whole conversation, so leave out what they wrote. ${agent ? "bounty_read_report has it." : "It is in the discussion of the finding."}`);
  const found = id && platform ? await platform.get(id) : null;
  // One that Flawtrail follows already can be taken from this account later. What is known about it stays, and people can say more.
  if (id && platform && !found && id !== row.report?.id) throw new Error(`${placeOf(programme)} has no report ${line(id, 60)} that this account submitted.`);
  if (found) {
    if (found.draft) throw new Error(`That is only a draft on ${placeOf(programme)}. Submit it there, and Flawtrail finds it.`);
    if (found.programme.id && found.programme.id !== programme.id) throw new Error(`That report went to ${found.programme.name || "another programme"}, and this engagement is for ${programme.name}.`);
    const taken = (await flawtrail.storage.list<Report>("report")).find((r) => r.finding !== finding && r.value.platform === programme.platform && r.value.id === found.id);
    if (taken) throw new Error("Another finding belongs to that report already.");
    report.id = found.id;
    // When it was handed in is for the platform to say.
    if (!row.report) report.handedIn = { at: found.sent, by: "" };
  } else {
    report.id = id;
    report.href = URL.parse(name)?.protocol === "https:" ? name : report.href;
  }

  // Another number is another report.
  const same = !row.report?.id || row.report.id === report.id;
  if (!same) delete report.pasted;
  // The window has it filled in, so the same as before is no change.
  const chosen = input.stands === undefined || input.stands === chosenFor(row.report) ? undefined : STATUSES[input.stands];
  const before = same ? byHandOf(row.report) : undefined;
  const theirs = found ?? (before ? { word: before.over } : { word: programme.platform === "other" ? "" : report.word, stand: report.stand });
  const own = !!found && !!platform?.tellsAll;
  const why = line(input.why, 500);
  let set: ByHand | undefined = before && { ...before, why: why || (agent ? before.why : "") };
  // Nobody corrects a report back to new: that is what it says in old notes.
  if (chosen && !own) set = sameAs(chosen, theirs) || (found && chosen.stand === "new") ? undefined : { word: chosen.word, stand: chosen.stand, over: theirs.word, by: who(flawtrail), at: now, why };
  report.byHand = set;
  delete report.duplicate;

  const pasted = wrote ? await savePasted(flawtrail, finding, programme, { text: wrote, on: input.wroteOn, now, messages: found?.messages ?? [], before: report.pasted, thread: `${programme.platform}:${report.id || finding}` }) : null;
  if (pasted) report.pasted = pasted.newest;

  if (found) {
    await refresh(flawtrail, platform!, { finding, report }, null, { ...ONCE }, found);
    await flawtrail.storage.delete("draft", { finding });
  } else {
    const { word, stand } = set ?? chosen ?? report;
    await flawtrail.storage.set("report", { ...report, word, stand, theirs: theirsOf(report.theirs, report.pasted), closed: isOpen(stand) ? "" : report.closed || now } satisfies Report, { finding });
  }
  const kept = (await flawtrail.storage.get<Report>("report", { finding }))!;
  // Whoever says where it stands after this has read it.
  const ours: Ours = { ...row.ours, ...(chosen && chosen.stand !== "asked" && kept.theirs && { seen: kept.theirs.at }) };
  if (ours.seen !== row.ours.seen) await flawtrail.storage.set("ours", ours, { finding });

  const place = placeOf(programme);
  const stays = byHandOf(kept);
  const said = [
    ...(chosen && stays?.over ? [`Saved. It stays “${kept.word}” until ${place} says something other than “${stays.over}”.`] : found && found.id !== row.report?.id ? [`Saved. Flawtrail follows ${nameOfReport(kept)} from now on.`] : wrote ? [] : ["Saved."]),
    ...(chosen && found && !stays && !sameAs(chosen, found) ? [`${place} says “${found.word}” itself, so that counts.`] : []),
    ...(!wrote ? [] : pasted ? ["What they wrote is in the discussion of the finding now."] : ["What they wrote was saved already."]),
  ];
  const mine = { ...row, report: kept, ours };
  const [waits] = turn({ rows: [mine], todos: [], scopes: [] }, choice);
  return { message: said.join(" ").slice(0, 300), ...(agent && { turn: waits ? `Yours. ${waits.title}` : standing(mine, choice).line, ...(waits && { id: waits.id }) }) };
}

export async function reviewRecord(flawtrail: Flawtrail, input: { finding: string }) {
  const { report, programme } = await rowOf(flawtrail, input.finding);
  const platform = await platformOf(flawtrail, programme.platform);
  const paid = report?.paid.reduce((all, p) => all + p.amount, 0);
  const set = byHandOf(report);
  const stands = chosenFor(report);
  const place = placeOf(programme);
  return {
    input: { ...(report && { report: report.href || report.id, ...(stands && { stands }), ...(set?.why && { why: set.why }), ...(paid && { paid, currency: report.paid[0]!.currency }) }), ...input },
    notes: [
      ...(platform?.tellsAll ? [{ tone: "info" as const, text: `Flawtrail gets everything else from ${place}, once it knows the number.` }] : []),
      ...(platform && !platform.tellsAll ? [{ tone: "info" as const, text: `${place} doesn’t tell Flawtrail what they wrote, what they paid, or that a report is a duplicate. Fill that in here. Paste one answer or the whole conversation: what is saved already isn’t saved twice.` }] : []),
      ...(set?.over ? [{ tone: "neutral" as const, text: `${setBy(report)}. What you choose here counts until ${place} says something new.` }] : []),
    ],
  };
}
