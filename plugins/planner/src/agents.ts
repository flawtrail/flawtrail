import type { Matter } from "./attention.ts";
import { isoDay, type Span, touches } from "./days.ts";
import type { Person } from "./people.ts";
import { listText, nameOf } from "./words.ts";

// The plan as an answer for an AI agent: days as dates, and only what was asked for.

/** Everyone who tests, with their tests in this time. */
export const bookedIn = (people: Person[], shown: Span) =>
  people
    .filter((p) => p.tester)
    .map((p) => ({
      name: p.name,
      tests: p.bookings.filter((b) => b.tests && touches(b, shown)).map((b) => ({ engagement: nameOf(b.engagement), from: isoDay(b.from), to: isoDay(b.to) })),
    }));

/** What needs attention, in a line each. */
export const linesOf = (matters: Matter[]) =>
  matters.map(({ title, items }) => ({
    what: title,
    which: items.map(({ who, text, engagements }) => (who ? `${who}, ${text}: ${listText(engagements.map((e) => e.code))}` : `${nameOf(engagements[0]!)}: ${text}`)),
  }));
