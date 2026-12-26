import { type Day, type Span, touches } from "../../src/days.ts";
import { type Labelled, type Placed, placeLabels } from "../../src/labels.ts";
import { type Away, type Bar, barWords, type Marked, type Row } from "../../src/rows.ts";
import { across, axis, background, place } from "./axis.ts";
import { assigns, awayIcon, icon, make, opens } from "./dom.ts";
import { explain } from "./tip.ts";

// The plan on a computer: a table with one row for each person or engagement,
// and time from left to right.

/** How wide the column with the names is. */
const NAMES = { people: 176, engagements: 250 };
/** Of words without a code, so much always shows. */
const ENOUGH = 70;
const AWAY_ICON = 17;

const pen = document.createElement("canvas").getContext("2d")!;
/** How wide text on a bar is, in pixels. */
function wide(text: string, bold = false): number {
  pen.font = `${bold ? 600 : 400} 12px ${getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(pen.measureText(text).width);
}

/** Puts a bar on its days and its line. Gives back the days of it that are in view. */
function put(element: HTMLElement, b: Labelled, { lane, words }: Placed, shown: Span): Span {
  const own = { from: Math.max(b.from, shown.from), to: Math.min(b.to, shown.to) };
  element.style.left = `${place(own.from, shown)}%`;
  element.style.width = `${place(own.to + 1, shown) - place(own.from, shown)}%`;
  element.style.setProperty("--lane", String(lane));
  element.style.setProperty("--least", `${b.least}px`);
  element.classList.toggle("words-end", words === "end");
  element.classList.toggle("began", b.from < shown.from);
  element.classList.toggle("goes-on", b.to > shown.to);
  return own;
}

function bar(b: Bar, least: number, placed: Placed, row: Row, shown: Span): HTMLElement {
  const days = make("i", { className: "days" });
  const words = make("span", { className: "words" }, ...(b.name ? [make("strong", { textContent: b.name })] : []), make("span", { textContent: b.rest }));
  const button = opens(b.engagement, `${row.id}/${b.engagement.id}`, { className: `bar ${b.look}`, ariaLabel: barWords(b) }, words, days);
  const own = put(button, { ...b, least }, placed, shown);
  days.append(...b.clashes.filter((c) => touches(c, own)).map((c) => across(make("i", { className: "twice" }), c, own)));
  explain(button, b);
  return make("li", {}, button);
}

function awayBar(a: Away, { least, withIcon }: AwayWords, placed: Placed, shown: Span): HTMLElement {
  // Its days are along the top, and in words for whoever can't see them.
  const element = make("span", { className: "bar away", title: `${a.title}, ${a.days}` }, make("span", { className: "words" }, ...(withIcon ? [awayIcon(a.kind)] : []), make("span", { textContent: a.title })), make("span", { className: "unseen", textContent: `, ${a.days}` }), make("i", { className: "days" }));
  put(element, { ...a, least }, placed, shown);
  return make("li", {}, element);
}

/** In words, under the days it is about, or as near as it fits. */
function clash(c: Marked, shown: Span): HTMLElement {
  const line = make("p", { className: "clash" }, icon("warning"), c.text);
  line.style.setProperty("--start", `${place(Math.max(c.from, shown.from), shown)}%`);
  line.style.setProperty("--letters", String(c.text.length));
  return line;
}

interface AwayWords {
  least: number;
  withIcon: boolean;
}
/** The icon only comes along where the days are long enough for it and the words. */
function awayWords(a: Away, shown: Span, width: number): AwayWords {
  const least = Math.min(ENOUGH, wide(a.title));
  const days = Math.min(a.to, shown.to) - Math.max(a.from, shown.from) + 1;
  const withIcon = (days * width) / (shown.to - shown.from + 1) >= AWAY_ICON + least;
  return { least: withIcon ? AWAY_ICON + least : least, withIcon };
}

function track(row: Row, shown: Span, width: number): HTMLElement {
  const bars = row.bars.map((b) => (b.name ? wide(b.name, true) : Math.min(ENOUGH, wide(b.rest))));
  const away = row.away.map((a) => awayWords(a, shown, width));
  const placed = placeLabels([...row.bars.map((b, i) => ({ ...b, least: bars[i]! })), ...row.away.map((a, i) => ({ ...a, least: away[i]!.least }))], shown, width);
  if (!placed.length) return make("p", { className: "none", textContent: "Nothing in this time" });
  const list = make("ul", { className: "bars" }, ...row.bars.map((b, i) => bar(b, bars[i]!, placed[i]!, row, shown)), ...row.away.map((a, i) => awayBar(a, away[i]!, placed[row.bars.length + i]!, shown)));
  list.style.setProperty("--lanes", String(Math.max(...placed.map((p) => p.lane)) + 1));
  list.prepend(...row.clashes.map((c) => across(make("li", { className: "band", ariaHidden: "true" }), c, shown)));
  return make("div", { className: "track" }, list, ...row.clashes.map((c) => clash(c, shown)));
}

/** `width`: how much room there is for all of it, in pixels. */
export function timeline(rows: Row[], shown: Span, now: Day, caption: string, width: number): HTMLElement {
  const perPerson = !rows.some((r) => r.engagement);
  const names = perPerson ? NAMES.people : NAMES.engagements;
  const body = rows.map((r) => {
    const title = r.engagement ? opens(r.engagement, r.id, { className: "link", textContent: r.title }) : make("span", { textContent: r.title });
    // Named by its words alone, so the button in it isn't read out with every bar of the row.
    const head = make("th", { scope: "row", ariaLabel: [r.title, r.detail].filter(Boolean).join(", ") }, title);
    if (r.assign) head.append(assigns(r.assign, `assign/${r.id}`, { className: "square assign", title: "Assign", ariaLabel: r.engagement ? `Assign testers to ${r.title}` : `Assign ${r.title} to an engagement` }, icon("assign")));
    if (r.detail) head.append(make("small", { textContent: r.detail }));
    return make("tr", {}, head, make("td", {}, track(r, shown, width - names - 2)));
  });
  const table = make(
    "table", {},
    make("caption", { className: "unseen", textContent: caption }),
    make("thead", {}, make("tr", {}, make("th", { scope: "col", textContent: perPerson ? "Person" : "Engagement" }), make("th", { scope: "col" }, make("span", { className: "unseen", textContent: "When" }), axis(shown, now)))),
    make("tbody", {}, ...body),
  );
  const element = make("div", { className: "timeline" }, background(shown, now), table);
  element.style.setProperty("--name", `${names}px`);
  return element;
}
