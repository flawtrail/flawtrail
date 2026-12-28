import type { Flawtrail, PluginReport, RefusedFile } from "@flawtrail/plugin-kit";
import { deliver } from "./answer.ts";
import * as desk from "./desk.ts";
import { addressOf, isFinal, type Status, type Waiting } from "./desk.ts";
import { allProblems, allReports, alone, type Attached, dropProblem, type Fetched, forget, inOrder, isLong, type Kept, type Line, loadFetched, loadReport, ratingOf, ruleOf, saveFetched, saveProblem, saveReport, saveText, sweep } from "./kept.ts";
import { dayOf, daysBetween, today } from "./dates.ts";
import { lastPublished } from "./page.ts";
import { type File, KEYS, readLetter, type Report, type Theirs, Unreadable } from "./protocol.ts";
import { isOpen } from "./turn.ts";

// Brings in what waits on the page's server. A message is only deleted there
// once it is stored here, so a run that stops halfway loses nothing: the next
// one finds it again, and knows what it has already.

const MB = 1024 * 1024;
/** What Flawtrail can fetch at once, and how large one file in it can be. */
export const LARGEST = 64 * MB;
const LARGEST_FILE = 25 * MB;
const fits = (x: File) => x.data.size <= LARGEST_FILE;
/** For one run. The rest comes in the next one, which starts right after. */
const MOST = { letters: 15, ms: 75_000 };
/** The inbox takes no more reports before somebody has looked at some of them. */
class Full extends Error {}

export async function fetchAll(f: Flawtrail): Promise<void> {
  const more = await sweep(f, 400);
  if (more) await f.schedules.start("fetch");
  if (!addressOf(f)) return;
  const before = await loadFetched(f);
  let s: Status;
  try {
    // Says so when they can't be used any more. Without this, every report would look as if it were for somebody else.
    await f.keys.public(KEYS);
    s = await desk.status(f);
  } catch (e) {
    return saveFetched(f, { ...before, error: (e as Error).message });
  }
  const now: Fetched = { at: new Date().toISOString(), error: "", version: s.version, published: s.published, full: false, warnings: await desk.problems(f, s, await lastPublished(f)) };
  const rest = await takeIn(f, s.waiting, now);
  await saveFetched(f, now);
  await deliverAll(f);
  await tidy(f, s.waiting);
  if (rest) await f.schedules.start("fetch");
}

/** Whether there is more than one run can take. */
async function takeIn(f: Flawtrail, waiting: Waiting[], now: Fetched): Promise<boolean> {
  const problems = new Map((await allProblems(f)).map((p) => [p.id, p]));
  const numbers = new Set(waiting.some((w) => w.first) ? (await allReports(f)).map((k) => k.number) : []);
  const began = Date.now();
  let [tried, taken] = [0, 0];
  const again = (w: Waiting) => problems.get(w.id)?.tries ?? 0;
  // What went wrong before comes last, so it never holds up the others. A report comes before what was written after it.
  for (const w of waiting.toSorted((a, b) => again(a) - again(b) || Number(b.first) - Number(a.first) || (a.at < b.at ? -1 : 1))) {
    if (problems.has(w.id) && !again(w)) continue;
    const kept = await loadReport(f, w.box);
    // Already here, and it stays there because of a file.
    if (kept?.lines.some((l) => l.left === w.id)) continue;
    if (now.full && !kept) continue;
    // When nothing came in, the next run waits for its time. It would only try the same ones again.
    if (tried === MOST.letters || Date.now() - began > MOST.ms) return taken > 0;
    tried++;
    try {
      await takeOne(f, w, kept, numbers);
      taken++;
      if (again(w)) await dropProblem(f, w);
    } catch (e) {
      const { code, message } = e as Error & { code?: string };
      const problem = { box: w.box, id: w.id, number: w.number, at: w.at };
      if (e instanceof Unreadable) await saveProblem(f, { ...problem, why: message });
      else if (e instanceof Full) now.full = true;
      // Somebody deleted it there a moment ago.
      else if (e instanceof desk.Refused && e.status === 404) continue;
      else if (e instanceof desk.Refused || code === "network") {
        now.error = message;
        f.log.warn(`${w.number} couldn't be fetched: ${message}`);
        // The server doesn't answer any more, so the others would have to wait for it too.
        if (!isFinal(e)) return false;
      } else {
        // Something here, for this message alone.
        f.log.warn(`${w.number} couldn't be taken in: ${message}`);
        await saveProblem(f, { ...problem, why: message, tries: again(w) + 1 });
      }
    }
  }
  return false;
}

async function takeOne(f: Flawtrail, w: Waiting, kept: Kept | null, numbers: Set<string>): Promise<void> {
  if (w.size > LARGEST) throw new Unreadable(`It is ${Math.ceil(w.size / MB)} MB, and Flawtrail can fetch ${LARGEST / MB}. Download it with the command line tool.`);
  if (!w.first && !kept) throw new Unreadable("It belongs to a report that isn't here.");
  const { letter, files } = await readLetter(f, await desk.download(f, w), w.box, kept?.hand ?? null);
  const stays = letter.kind === "report" ? await takeReport(f, w, letter, files, kept, numbers) : await takeLater(f, w, letter, files);
  for (const x of files) await f.bytes.drop(x.data);
  if (!stays) await desk.received(f, w);
}

/** Returns whether it has to stay on the server. */
async function takeReport(f: Flawtrail, w: Waiting, r: Report, files: File[], kept: Kept | null, numbers: Set<string>): Promise<boolean> {
  if (kept) {
    // The run before stopped after storing it. Another report in the same box can't be from its reporter.
    if (kept.lines[0]?.id !== r.id) throw new Unreadable("There is a report with this number already.");
    return kept.lines[0].left === w.id;
  }
  // The server chooses the number, and people here find a report by it. One that is taken belongs to somebody else.
  const number = numbers.has(w.number) ? `${w.number}-${w.box.slice(0, 4)}` : w.number;
  numbers.add(number);
  const bad = ratingOf(f, r.bad);
  const { refused } = await f.inbox.add([asFinding(f, number, r, bad, files)]).catch((e: Error & { code?: string }) => {
    throw e.code === "limit" ? new Full(e.message) : e;
  });
  const line = await store(f, w, r, files, refused);
  await saveReport(f, { box: w.box, number, arrived: w.at, title: r.title, where: r.where, who: r.name, email: r.email, language: r.language, bad, hand: r.hand, reply: r.reply, lines: [line], told: {} });
  return !!line.left;
}
const takeLater = (f: Flawtrail, w: Waiting, letter: Exclude<Theirs, Report>, files: File[]): Promise<boolean> =>
  alone(f, w.box, async (k) => {
    const same = k.lines.find((l) => l.id === letter.id);
    if (same) return same.left === w.id;
    if (isLong(k)) throw new Unreadable("This conversation is as long as Letterbox can keep. Reply that they can send a new report about the rest.");
    const fit = files.filter(fits);
    let refused: RefusedFile[] = [];
    if (fit.length) {
      refused = await f.inbox.attach(ruleOf(w.box), fit.map((x) => ({ caption: `From ${k.who || "the reporter"} on ${dayOf(w.at)}`, file: x.data, name: x.name }))).then(
        (r) => r.refused,
        // It has as much evidence as it can have, or can't have any more. What they wrote still has to come in.
        (e: Error & { code?: string }) => {
          if (!["limit", "forbidden", "not_found", "conflict"].includes(e.code ?? "")) throw e;
          return fit.map((x) => ({ name: x.name, why: e.message }));
        },
      );
    }
    const line = await store(f, w, letter, files, refused);
    await saveReport(f, { ...k, lines: [...k.lines, line], ...(letter.kind === "credit" && { credit: { name: letter.name, link: letter.link } }) });
    return !!line.left;
  });

async function store(f: Flawtrail, w: Waiting, letter: Theirs, files: File[], refused: RefusedFile[]): Promise<Line> {
  const why = new Map([...files.filter((x) => !fits(x)).map((x) => [x.name, `Flawtrail keeps files up to ${LARGEST_FILE / MB} MB.`] as const), ...refused.map((x) => [x.name, x.why] as const)]);
  return {
    id: letter.id,
    side: "them",
    kind: letter.kind,
    n: letter.n,
    seen: letter.seen,
    // Their clock can say anything.
    at: w.at,
    parts: await saveText(f, w.box, letter.id, { ...letter, ...(files.length && { files: files.map((x): Attached => ({ name: x.name, size: x.data.size, ...(why.has(x.name) && { refused: why.get(x.name)! }) })) }) }),
    ...(why.size && { left: w.id }),
  };
}

/** A report as the shared inbox takes it. */
function asFinding(f: Flawtrail, number: string, r: Report, bad: Kept["bad"], files: File[]): PluginReport {
  const long = r.how.length > 50_000;
  const said = [long ? r.how.slice(0, 50_000).toWellFormed() : r.how, long ? "The rest is in Letterbox." : "", ...r.asked.filter((a) => a.answer).map((a) => `**${a.question.replace(/[*_\\`]/g, "\\$&")}**\n\n${a.answer}`)];
  let description = "";
  for (const part of said) if (part && description.length + part.length < 59_000) description += `${description && "\n\n"}${part}`;
  return {
    ...ruleOf(r.box),
    title: r.title,
    // Something has to be there. The hint says that nobody has rated it.
    severity: bad.severity ?? "medium",
    ...(bad.vector && { cvss: bad.vector }),
    affected: r.where ? [r.where] : [],
    description,
    hint: `${number} on ${addressOf(f).replace(/^https?:\/\//, "")}, ${r.name ? `from ${r.name}` : "without a name"}.${bad.severity ? "" : " They didn't rate the severity."} Reply in Letterbox.`,
    evidence: files.filter(fits).map((x) => ({ caption: "From the reporter", file: x.data, name: x.name })),
  };
}

/** Sends again what didn't arrive. */
async function deliverAll(f: Flawtrail): Promise<void> {
  const until = Date.now() + 20_000;
  for (const { box, lines } of await allReports(f)) {
    if (Date.now() < until && lines.some((l) => l.waits)) await alone(f, box, (k) => deliver(f, k)).catch((e: Error) => f.log.warn(e.message));
  }
}

/** Without `left` on what is no longer on the server. */
export const without = (k: Kept, isGone: (id: string) => boolean): Kept => ({ ...k, lines: k.lines.map(({ left, ...l }) => (left && !isGone(left) ? { ...l, left } : l)) });

async function tidy(f: Flawtrail, waiting: Waiting[]): Promise<void> {
  const there = new Set(waiting.map((w) => w.id));
  const isGone = (id: string) => !there.has(id);
  for (const p of await allProblems(f)) if (isGone(p.id)) await dropProblem(f, p);
  const all = await allReports(f);
  // The server deletes what nobody has fetched for a while.
  for (const { box, lines } of all) if (lines.some((l) => l.left && isGone(l.left))) await alone(f, box, (k) => saveReport(f, without(k, isGone)));
  const days = Number(f.settings.deleteAfter) || 0;
  const isOld = (k: Kept) => !isOpen(k) && daysBetween(dayOf(inOrder(k).at(-1)?.at ?? k.arrived), today()) >= days;
  const old = days ? all.filter(isOld) : [];
  if (!old.length) return;
  // Asked again, because something may have come since this run began. What nobody here has read isn't deleted.
  const now = (await desk.status(f)).waiting;
  for (const { box, number } of old) {
    await alone(f, box, async (k) => {
      const unread = now.some((w) => w.box === box && !k.lines.some((l) => l.left === w.id));
      if (!unread && isOld(k)) await removeReport(f, k);
    }).catch((e: Error) => f.log.warn(`${number} couldn't be deleted: ${e.message}`));
  }
}
/** Here and on the server. The finding stays, when it became one. */
export async function removeReport(f: Flawtrail, k: Kept): Promise<void> {
  await desk.remove(f, k.box);
  if (await forget(f, k)) await f.schedules.start("fetch");
}
