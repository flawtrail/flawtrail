import type { Item, Matter } from "../../src/attention.ts";
import type { Day } from "../../src/days.ts";
import { canAssign } from "../../src/engagements.ts";
import { nameOf } from "../../src/words.ts";
import { $, assigns, button, icon, make, opens } from "./dom.ts";

// One line above the plan that counts what somebody should look at. The lists
// open one at a time, so the plan stays in view.

const ALL = "all";
/** The matter that is open; on a phone they open together. */
let chosen = "";

function item(i: Item, { id, change }: Matter, show: (day: Day) => void): HTMLElement {
  const links = i.engagements.map((e) => {
    const key = `${id}/${i.who}/${e.id}`;
    const link = opens(e, key, { className: "link", textContent: nameOf(e) });
    return make("p", {}, link, ...(canAssign(e) ? [assigns({ engagement: e.id }, `${key}/change`, { className: "small", textContent: change, ariaLabel: `${change}: ${nameOf(e)}` })] : []));
  });
  const { day } = i;
  return make(
    "li", {},
    make("div", {}, ...(i.who ? [make("strong", { textContent: i.who })] : []), make("span", { textContent: i.text })),
    make("div", {}, ...links),
    ...(day === null ? [] : [button({ className: "small", textContent: "Show", ariaLabel: `Show ${i.who || nameOf(i.engagements[0]!)} on the plan` }, () => show(day))]),
  );
}

const items = (m: Matter, show: (day: Day) => void) => make("ul", { ariaLabel: m.title }, ...m.items.map((i) => item(i, m, show)));

/** Where there is room, one button for each matter. */
function heads(matters: Matter[], press: (id: string) => void): HTMLElement {
  return make(
    "div", { className: "row" },
    ...matters.map((m) => {
      const b = button({ className: "matter", ariaExpanded: String(m.id === chosen) }, () => press(m.id), ...(m.id === "twice" || m.id === "away" ? [icon("warning")] : []), m.title);
      b.dataset.key = m.id;
      return b;
    }),
  );
}

export function showAttention(matters: Matter[], show: (day: Day) => void, wide: boolean): void {
  const press = (id: string) => {
    chosen = chosen === id ? "" : id;
    draw();
    document.querySelector<HTMLElement>(`[data-key="${id}"]`)?.focus();
  };
  const draw = () => {
    const count = $("count");
    const box = $("attention");
    if (wide) {
      const open = matters.find((m) => m.id === chosen);
      count.replaceChildren();
      box.replaceChildren(heads(matters, press), ...(open ? [items(open, show)] : []));
      box.hidden = !matters.length;
      return;
    }
    // On a phone a number beside the days, and all of it together after a tap.
    const many = matters.reduce((n, m) => n + m.items.length, 0);
    const b = button({ className: "matter", ariaExpanded: String(!!chosen), ariaLabel: `Needs attention: ${many}` }, () => press(chosen || ALL), icon("warning"), String(many));
    b.dataset.key = chosen || ALL;
    count.replaceChildren(...(many ? [b] : []));
    const open = chosen ? matters : [];
    box.replaceChildren(...open.flatMap((m) => [make("h3", { textContent: m.title }), items(m, show)]));
    box.hidden = !open.length;
  };
  draw();
}
