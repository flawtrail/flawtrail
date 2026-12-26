import { type Day, dayOfMonth, monthsIn, type Span, weekday } from "../../src/days.ts";
import { make } from "./dom.ts";

// The days along the top, and what is behind the bars: weekends, the months
// and today. All of it is decoration: every bar says its dates in words.

/** Where a day starts, in percent of the time on the screen. */
export const place = (day: Day, { from, to }: Span): number => ((day - from) / (to - from + 1)) * 100;

/** Puts an element from the first of these days to the last. */
export function across<T extends HTMLElement>(element: T, days: Span, shown: Span): T {
  const left = place(Math.max(days.from, shown.from), shown);
  element.style.left = `${left}%`;
  element.style.width = `${place(Math.min(days.to, shown.to) + 1, shown) - left}%`;
  return element;
}

const daysOf = (s: Span) => Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i);

export function axis(shown: Span, now: Day): HTMLElement {
  const size = shown.to - shown.from + 1;
  const months = monthsIn(shown).map((m, i) => {
    const part = (m.to - m.from + 1) / size;
    const year = i === 0 || m.name === "January" ? ` ${m.year}` : "";
    // By how many letters fit on the narrowest screen that shows this. Too many: the short name, or none.
    const fits = (text: string) => text.length * 0.0112 < part;
    const text = [m.name, m.name.slice(0, 3)].map((name) => name + year).find(fits) ?? "";
    return across(make("span", { className: "month", textContent: text }), m, shown);
  });
  const every = size > 31 ? daysOf(shown).filter((d) => weekday(d) === 0) : daysOf(shown);
  // Today's own number is always there, and a Monday right beside it would be under it.
  const free = size > 31 ? size * 0.035 : 0;
  const days = every.filter((d) => Math.abs(d - now) > free).map((d) => ({ d, className: "day" }));
  if (now >= shown.from && now <= shown.to) days.push({ d: now, className: "day now" });
  const numbers = days.map(({ d, className }) => across(make("span", { className }, make("b", { textContent: String(dayOfMonth(d)) })), { from: d, to: d }, shown));
  return make("div", { className: "axis", ariaHidden: "true" }, ...months, ...numbers);
}

export function background(shown: Span, now: Day): HTMLElement {
  const back = make("div", { className: "back", ariaHidden: "true" });
  // The time shown is made of whole weeks, so no weekend is cut in two.
  for (const d of daysOf(shown)) if (weekday(d) === 5) back.append(across(make("i", { className: "weekend" }), { from: d, to: d + 1 }, shown));
  for (const m of monthsIn(shown).slice(1)) back.append(across(make("i", { className: "first" }), { from: m.from, to: m.from }, shown));
  if (now >= shown.from && now <= shown.to) back.append(across(make("i", { className: "today" }), { from: now, to: now }, shown));
  return back;
}
