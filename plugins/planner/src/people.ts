import { type Day, type Span, toDay, touches } from "./days.ts";
import { type Engagement, isOpen, tests, windowOf } from "./engagements.ts";
import { join, type Overlap, overlaps } from "./overlap.ts";

// The engagements turned round: what each person is on, and when they are
// booked twice or away.

export interface Booking extends Span {
  engagement: Engagement;
  role: string;
  /** Does the testing, so this takes up their days. */
  tests: boolean;
}
export type Clash = Overlap<Booking>;
/** Why somebody can't test: "holiday", "conference" or "training", and which one when Flawtrail knows. */
export interface Reason {
  kind: string;
  name: string;
}
/** Whole days, "2027-08-05" to "2027-08-08". */
export interface TimeAway extends Reason {
  person: string;
  start: string;
  end: string;
}
export type Stay = Span & Reason;
/** Days on which somebody is away and booked for a test. */
export interface Missed extends Stay {
  bookings: Booking[];
}
/** Somebody whose role in Flawtrail lets them test. */
export interface Tester {
  id: string;
  name: string;
  /** "Pentester", or "External consultant, Fjellvakt Security". */
  job: string;
  /** They test and don't plan, so they have a row when nothing is planned too: that is who can take the next test. */
  always: boolean;
}
export interface Person {
  id: string;
  name: string;
  /** Empty when their role doesn't let them test, or Flawtrail doesn't say. */
  job: string;
  /** Only engagements with a test window. */
  bookings: Booking[];
  /** Booked twice today or later. What is over can't be planned any better. */
  clashes: Clash[];
  away: Stay[];
  /** Booked while they are away, today or later. */
  missed: Missed[];
  /** Has a row whatever is planned: testing is their job, or they are lead or tester on something open. */
  tester: boolean;
}

/** Everyone on a team and everyone whose job is testing, by name. Agents aren't people: they can test any number of things at once. */
export function peopleOf(engagements: Engagement[], testers: Tester[], away: TimeAway[], now: Day): Person[] {
  const jobs = new Map(testers.map((t) => [t.id, t.job]));
  const start = (id: string, name: string, tester = false): Person => ({ id, name, job: jobs.get(id) ?? "", bookings: [], clashes: [], away: [], missed: [], tester });
  const people = new Map(testers.filter((t) => t.always).map((t) => [t.id, start(t.id, t.name, true)]));
  for (const engagement of engagements) {
    const window = windowOf(engagement);
    for (const member of engagement.team) {
      if (member.role === "agent") continue;
      const person = people.get(member.id) ?? start(member.id, member.name);
      people.set(member.id, person);
      if (window) person.bookings.push({ ...window, engagement, role: member.role, tests: tests(member) });
      if (tests(member) && isOpen(engagement)) person.tester = true;
    }
  }
  for (const { person, kind, name, start: first, end } of away) {
    const [from, to] = [toDay(first), toDay(end)];
    if (from !== null && to !== null && from <= to) people.get(person)?.away.push({ from, to, kind, name });
  }
  for (const person of people.values()) {
    // Their own tests first, so those get the upper lines.
    person.bookings.sort((a, b) => Number(b.tests) - Number(a.tests) || a.from - b.from || b.to - a.to);
    const ahead = person.bookings.filter((b) => b.tests && isOpen(b.engagement));
    person.clashes = overlaps(ahead).filter((c) => c.to >= now);
    person.away = join(person.away, (a, b) => a.kind === b.kind && a.name === b.name);
    person.missed = person.away.flatMap((a) => {
      const bookings = ahead.filter((b) => touches(b, a)).sort((x, y) => x.from - y.from);
      if (!bookings.length) return [];
      const days = { from: Math.max(a.from, bookings[0]!.from), to: Math.min(a.to, Math.max(...bookings.map((b) => b.to))) };
      return days.to >= now ? [{ ...a, ...days, bookings }] : [];
    });
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}
