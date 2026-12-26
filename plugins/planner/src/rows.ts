import { type Day, type Span, spanText, touches } from "./days.ts";
import { canAssign, type Engagement, isOpen, tests, windowOf } from "./engagements.ts";
import type { Booking, Clash, Missed, Person } from "./people.ts";
import { awayText, awayTitle, clashText, listText, missedText, nameOf, roleText, statusText, teamText, typeText } from "./words.ts";

// The rows of the plan in words and days. The time line and the list for
// phones draw the same ones.

/** Days somebody should look at, because of two tests or time away, and that in words. */
export interface Marked extends Span {
  text: string;
}
/** When somebody is away. */
export interface Away extends Span {
  kind: string;
  title: string;
  /** The days in words. */
  days: string;
}
export interface Bar extends Span {
  engagement: Engagement;
  /** What it looks like: a status, "done" for what is delivered, or "along" for somebody who doesn't test. */
  look: "planned" | "active" | "reporting" | "done" | "along";
  /** On the bar: the part that matters most, and the rest. */
  name: string;
  rest: string;
  /** Everything about it: shown beside the bar, and read out. */
  facts: { label: string; value: string }[];
  /** The clashes this one is part of. */
  clashes: Marked[];
}
export interface Row {
  id: string;
  title: string;
  /** A smaller line under the title. */
  detail: string;
  /** The engagement this row is about. */
  engagement: Engagement | null;
  bars: Bar[];
  /** Of the person this row is about. */
  away: Away[];
  clashes: Marked[];
  /** What the button to assign somebody starts with; null when whoever is looking can't. */
  assign: { engagement?: string; person?: string } | null;
}

const lookOf = (e: Engagement): Bar["look"] => (isOpen(e) ? (e.status as Bar["look"]) : "done");
const facts = (e: Engagement, span: Span, now: Day, role?: string) => [
  { label: "Test window", value: spanText(span, now) },
  { label: "Status", value: statusText(e) },
  ...(role ? [{ label: "Role", value: roleText(role) }] : []),
  ...(e.customer ? [{ label: "Customer", value: e.customer }] : []),
  { label: "Type", value: typeText(e) },
  { label: "Team", value: teamText(e) },
];

/** One row for each person who tests something, and for others who are on something in this time. */
export function rowsByPerson(people: Person[], shown: Span, now: Day, canPlan: boolean): Row[] {
  const marked = (c: Clash): Marked => ({ from: c.from, to: c.to, text: clashText(c, now) });
  const missed = (m: Missed): Marked => ({ from: m.from, to: m.to, text: missedText(m, now) });
  const bar = (b: Booking, p: Person): Bar => ({
    from: b.from, to: b.to, engagement: b.engagement, name: b.engagement.code, rest: b.engagement.title,
    look: b.tests || !isOpen(b.engagement) ? lookOf(b.engagement) : "along",
    facts: facts(b.engagement, b, now, b.role),
    clashes: [...p.clashes.filter((c) => c.spans.includes(b)).map(marked), ...p.missed.filter((m) => m.bookings.includes(b)).map(missed)],
  });
  return people
    .map((p) => ({
      id: p.id, title: p.name, detail: p.job, engagement: null, tester: p.tester, assign: canPlan && p.job ? { person: p.id } : null,
      bars: p.bookings.filter((b) => touches(b, shown)).map((b) => bar(b, p)),
      away: p.away.filter((a) => touches(a, shown)).map((a) => ({ from: a.from, to: a.to, kind: a.kind, title: awayTitle(a), days: spanText(a, now) })),
      clashes: [...p.clashes.filter((c) => touches(c, shown)).map(marked), ...p.missed.filter((m) => touches(m, shown)).map(missed)],
    }))
    .filter((r) => r.tester || r.bars.length);
}

/** A clash seen from one engagement: only the days and the others that touch it. */
function clashFrom(e: Engagement, window: Span, person: string, c: Clash, now: Day): Marked {
  const days = { from: Math.max(c.from, window.from), to: Math.min(c.to, window.to) };
  const others = c.spans.filter((b) => b.engagement.id !== e.id && touches(b, days)).map((b) => b.engagement.code);
  return { ...days, text: `${spanText(days, now)}: ${person} is also on ${listText(others)}` };
}

/** Somebody who is away, seen from one engagement. */
function missedFrom(window: Span, person: string, m: Missed, now: Day): Marked {
  const days = { from: Math.max(m.from, window.from), to: Math.min(m.to, window.to) };
  return { ...days, text: `${spanText(days, now)}: ${person} is ${awayText(m)}` };
}

/** One row for each engagement in this time, the first to start on top. */
export function rowsByEngagement(engagements: Engagement[], people: Person[], shown: Span, now: Day): Row[] {
  const rows: (Row & Span)[] = [];
  for (const e of engagements) {
    const window = windowOf(e);
    if (!window || !touches(window, shown)) continue;
    const testers = e.team.filter(tests).map((m) => m.name);
    const here = (all: Booking[]) => all.some((b) => b.engagement.id === e.id);
    const clashes = people
      .flatMap((p) => [...p.clashes.filter((c) => here(c.spans)).map((c) => clashFrom(e, window, p.name, c, now)), ...p.missed.filter((m) => here(m.bookings)).map((m) => missedFrom(window, p.name, m, now))])
      .sort((a, b) => a.from - b.from);
    rows.push({
      ...window, id: e.id, title: e.title, detail: `${e.code} · ${e.customer ?? typeText(e)}`, engagement: e, assign: canAssign(e) ? { engagement: e.id } : null,
      bars: [{ ...window, engagement: e, look: lookOf(e), name: "", rest: testers.join(", ") || "Nobody to test it", facts: facts(e, window, now), clashes }],
      away: [],
      clashes: clashes.filter((c) => touches(c, shown)),
    });
  }
  return rows.sort((a, b) => a.from - b.from || (a.detail < b.detail ? -1 : 1));
}

/** A bar for somebody who can't see it. It starts with the words on the bar, for people who say them to press it. */
export const barWords = (b: Bar): string => [...new Set([`${b.name} ${b.rest}`.trim(), nameOf(b.engagement)]), ...b.facts.map((f) => `${f.label}: ${f.value}`), ...b.clashes.map((c) => c.text)].join(". ");
