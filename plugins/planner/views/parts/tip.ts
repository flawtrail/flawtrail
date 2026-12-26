import type { Bar } from "../../src/rows.ts";
import { nameOf } from "../../src/words.ts";
import { make } from "./dom.ts";

// Everything about a bar, beside it: with the pointer over it or the keyboard
// on it. A bar has the same words in its label, so this is hidden from
// screen readers.

const tip = make("div", { className: "tip", hidden: true, ariaHidden: "true" });
document.body.append(tip);
let leaving = 0;

const hide = () => void (tip.hidden = true);
/** Not at once, so the pointer can move onto it to copy something. */
const leave = () => void (leaving = window.setTimeout(hide, 150));
const stay = () => window.clearTimeout(leaving);
tip.addEventListener("pointerenter", stay);
tip.addEventListener("pointerleave", leave);
addEventListener("keydown", (e) => e.key === "Escape" && hide());

function show(at: DOMRect, bar: Bar): void {
  stay();
  const facts = make("dl", {}, ...bar.facts.flatMap((f) => [make("dt", { textContent: f.label }), make("dd", { textContent: f.value })]));
  tip.replaceChildren(make("strong", { textContent: nameOf(bar.engagement) }), facts, ...bar.clashes.map((c) => make("p", { className: "warning", textContent: c.text })));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  const left = Math.max(8, Math.min(at.left, innerWidth - width - 8));
  const below = at.bottom + 6 + height <= innerHeight;
  tip.style.left = `${left + scrollX}px`;
  tip.style.top = `${(below ? at.bottom + 6 : Math.max(4, at.top - height - 6)) + scrollY}px`;
}

export function explain(element: HTMLElement, bar: Bar): void {
  // On a touch screen a tap opens the engagement, and this would only flash by.
  element.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && show(element.getBoundingClientRect(), bar));
  element.addEventListener("pointerleave", leave);
  element.addEventListener("focus", () => element.matches(":focus-visible") && show(element.getBoundingClientRect(), bar));
  element.addEventListener("blur", hide);
}
export { hide as hideTip };
