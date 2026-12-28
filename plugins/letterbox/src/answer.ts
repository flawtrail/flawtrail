import type { Flawtrail } from "@flawtrail/plugin-kit";
import { isFinal, Refused, reply } from "./desk.ts";
import { dropText, type Kept, type Line, loadText, of, place, saveReport, saveText, toldIn } from "./kept.ts";
import type { Change, Ours } from "./protocol.ts";

// Writing to somebody who reported something. Every letter gets a number, and
// their page notices when one is missing. So a letter that may have arrived is
// sent again as it is, and one that surely didn't gives its number back.

export interface Answer {
  /** As the reporter sees it. "" for the name of the company alone. */
  from: string;
  /** Who wrote it, for the team. */
  by: string;
  text: string;
  change: Change;
  /** The last thing they wrote that `by` had read. */
  read: number;
  once: string;
}

/**
 * Sends what waits, in its order. When the server surely took none of it, the
 * ones in `fresh` are dropped again and this throws: whoever wrote them still
 * has the text in front of them. Older ones stay, with why, for people to see.
 */
export async function deliver(f: Flawtrail, k: Kept, fresh: string[] = []): Promise<Kept> {
  // What isn't sent by then goes with the schedule. A person can't wait that long.
  const until = Date.now() + (f.person ? 8000 : 60_000);
  let now = k;
  for (const line of k.lines) {
    if (!line.waits) continue;
    if (Date.now() > until) return now;
    const letter = (await loadText(f, k.box, line)) as Ours;
    // Kept before it goes out, because this run can be stopped while the server answers.
    if (!line.tried) await saveReport(f, (now = { ...now, lines: now.lines.map((l) => (l.id === line.id ? { ...l, tried: true, refused: false } : l)) }));
    try {
      await reply(f, letter, [], k.reply);
    } catch (e) {
      // No to this attempt says nothing about the one before it, unless it is no to all of them.
      const refused = isFinal(e) && (!line.tried || [404, 413].includes((e as Refused).status));
      const lost = refused ? now.lines.filter((l) => l.waits && fresh.includes(l.id)) : [];
      now = { ...now, lines: now.lines.filter((l) => !lost.includes(l)).map((l) => (l.id === line.id ? { ...l, waits: (e as Error).message, refused, tried: !refused } : l)) };
      now.told = await toldIn(f, now);
      await saveReport(f, now);
      for (const l of lost) await dropText(f, k.box, l);
      if (lost.length) throw e;
      return now;
    }
    const { waits: _waits, refused: _refused, tried: _tried, ...arrived } = line;
    now = { ...now, lines: now.lines.map((l) => (l.id === line.id ? arrived : l)) };
    await saveReport(f, now);
  }
  return now;
}

/** What changed, and then what it means, in one go. */
export async function write(f: Flawtrail, k: Kept, { from, by, text, change, read, once }: Answer): Promise<Kept> {
  const letters: Ours[] = [];
  const { n, seen } = place(k, read);
  const next = () => ({ id: f.uuid(), box: k.box, at: new Date().toISOString(), n: n + letters.length, seen });
  if (Object.keys(change).length) letters.push({ ...next(), kind: "state", ...change });
  if (text) letters.push({ ...next(), kind: "message", from, text });
  const lines = await Promise.all(letters.map(async (l): Promise<Line> => ({ id: l.id, side: "us", kind: l.kind, n: l.n, seen: l.seen, at: l.at, by, ...(once && { once }), parts: await saveText(f, k.box, l.id, l), waits: "It is on its way." })));
  const now = { ...k, lines: [...k.lines, ...lines] };
  now.told = await toldIn(f, now);
  await saveReport(f, now);
  return deliver(f, now, lines.map((l) => l.id));
}
/** Takes back what the server said no to. The ones after it were never sent, so they move up. */
export async function takeBack(f: Flawtrail, k: Kept, id: string): Promise<Kept> {
  const line = k.lines.find((l) => l.id === id && l.refused);
  if (!line) throw new Error("It may have arrived already, so it can't be taken back.");
  const later = of(k, "us").filter((l) => l.n > line.n);
  for (const l of later) await saveText(f, k.box, l.id, { ...(await loadText(f, k.box, l)), n: l.n - 1 });
  const now = { ...k, lines: k.lines.filter((l) => l !== line).map((l) => (later.includes(l) ? { ...l, n: l.n - 1 } : l)) };
  now.told = await toldIn(f, now);
  await saveReport(f, now);
  await dropText(f, k.box, line);
  return now;
}

/** For the team only. */
export async function note(f: Flawtrail, k: Kept, by: string, text: string): Promise<Kept> {
  const id = f.uuid();
  const line: Line = { id, side: "note", kind: "note", n: 0, seen: 0, at: new Date().toISOString(), by, parts: await saveText(f, k.box, id, { kind: "note", text }) };
  const now = { ...k, lines: [...k.lines, line] };
  await saveReport(f, now);
  return now;
}
