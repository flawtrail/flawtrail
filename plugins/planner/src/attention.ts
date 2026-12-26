import { type Day, spanText, toDay } from "./days.ts";
import { type Engagement, isOpen, tests, windowOf } from "./engagements.ts";
import type { Person } from "./people.ts";
import { awayText } from "./words.ts";

// What somebody who plans should look at. It covers everything that isn't
// over, also what is outside the time on the screen.

export interface Item {
  /** Who it is about, when it is a person. */
  who: string;
  text: string;
  engagements: Engagement[];
  /** Where to look on the time line; null without dates. */
  day: Day | null;
}
export interface Matter {
  id: "twice" | "away" | "undated" | "unstaffed" | "late";
  title: string;
  /** What the button beside each engagement says: it opens the window for its team and dates. */
  change: string;
  items: Item[];
}

function missing(e: Engagement): string {
  if (toDay(e.start) === null) return toDay(e.end) === null ? "No dates" : "No first day";
  return toDay(e.end) === null ? "No last day" : "The last day is before the first";
}

export function attention(engagements: Engagement[], people: Person[], now: Day): Matter[] {
  const open = engagements.filter(isOpen);
  // Once people write the report the testing is done, so dates and testers no longer matter.
  const ahead = open.filter((e) => e.status !== "reporting");
  const item = (e: Engagement, text: string, day: Day | null = null): Item => ({ who: "", text, engagements: [e], day });

  const twice = people
    .flatMap((p) => p.clashes.map((c): Item => ({ who: p.name, text: spanText(c, now), engagements: c.spans.map((b) => b.engagement), day: c.from })))
    .sort((a, b) => a.day! - b.day!);
  const away = people
    .flatMap((p) => p.missed.map((m): Item => ({ who: p.name, text: `${spanText(m, now)}, ${awayText(m)}`, engagements: m.bookings.map((b) => b.engagement), day: m.from })))
    .sort((a, b) => a.day! - b.day!);
  const undated = ahead.filter((e) => !windowOf(e)).map((e) => item(e, missing(e)));
  const dated = ahead.flatMap((e) => {
    const window = windowOf(e);
    return window ? [{ e, ...window }] : [];
  }).sort((a, b) => a.from - b.from);
  const unstaffed = dated.filter((d) => d.to >= now && !d.e.team.some(tests)).map((d) => item(d.e, spanText(d, now), d.from));
  const late = dated.filter((d) => d.to < now).map((d) => item(d.e, `Last day ${spanText({ from: d.to, to: d.to }, now)}, still ${d.e.status === "planned" ? "planned" : "in testing"}`, d.from));

  const some = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
  const matters: Matter[] = [
    { id: "twice", title: `${some(people.filter((p) => p.clashes.length).length)} booked twice`, change: "Change", items: twice },
    { id: "away", title: `${some(people.filter((p) => p.missed.length).length)} booked while away`, change: "Change", items: away },
    { id: "unstaffed", title: `${unstaffed.length} without a tester`, change: "Assign", items: unstaffed },
    { id: "late", title: `${late.length} past the last day`, change: "Change dates", items: late },
    { id: "undated", title: `${undated.length} without dates`, change: "Set dates", items: undated },
  ];
  return matters.filter((m) => m.items.length);
}
