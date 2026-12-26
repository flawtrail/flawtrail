import { spanText, type Day } from "../../src/days.ts";
import { type Away, type Bar, type Row } from "../../src/rows.ts";
import { assigns, awayIcon, icon, make, opens } from "./dom.ts";

// The same rows on a phone, one under the other. The days are in words, so
// nothing has to scroll sideways. What is wrong is marked on the engagement and
// counted under the name, and one tap away in full.

function entry(b: Bar, row: Row, now: Day): HTMLElement {
  const fact = (label: string) => b.facts.find((f) => f.label === label)?.value;
  const days = b.clashes.length ? make("span", { className: "warning" }, icon("warning"), spanText(b, now)) : spanText(b, now);
  const rest = [fact("Status"), fact("Role")].filter(Boolean).map((f) => ` · ${f}`).join("");
  const words = b.name ? `${b.name} ${b.rest}` : b.rest;
  return make("li", {}, opens(b.engagement, `${row.id}/${b.engagement.id}`, { className: `entry ${b.look}` }, make("span", {}, words), make("small", {}, days, rest)));
}
const awayEntry = (a: Away) => make("li", { className: "entry away" }, make("span", {}, awayIcon(a.kind), a.title), make("small", { textContent: a.days }));

function section(r: Row, now: Day): HTMLElement {
  const entries = [...r.bars.map((b) => ({ from: b.from, element: entry(b, r, now) })), ...r.away.map((a) => ({ from: a.from, element: awayEntry(a) }))].sort((a, b) => a.from - b.from);
  const detail = [r.detail, entries.length ? "" : "Nothing in this time"].filter(Boolean).join(" · ");
  const many = r.clashes.length;
  return make(
    "section", {},
    make(
      "div", { className: "head" },
      make("div", {}, make("h3", { textContent: r.title }), ...(detail ? [make("small", { textContent: detail })] : [])),
      ...(r.assign ? [assigns(r.assign, `assign/${r.id}`, { className: "square", ariaLabel: `Assign ${r.title}` }, icon("assign"))] : []),
    ),
    ...(many ? [make("details", {}, make("summary", { className: "clash" }, icon("warning"), `${many} ${many === 1 ? "warning" : "warnings"}`, icon("right")), ...r.clashes.map((c) => make("p", { textContent: c.text })))] : []),
    ...(entries.length ? [make("ul", {}, ...entries.map((e) => e.element))] : []),
  );
}

export const list = (rows: Row[], now: Day): HTMLElement => make("div", { className: "list" }, ...rows.map((r) => section(r, now)));
