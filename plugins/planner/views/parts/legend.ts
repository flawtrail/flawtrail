import { make } from "./dom.ts";

// What the looks of a bar mean, and what this screen can't know.

const LOOKS = [
  ["planned", "Planned"],
  ["active", "Testing"],
  ["reporting", "Reporting"],
  ["done", "Delivered or closed"],
  ["along", "Reviews or reads along"],
] as const;

export function legend(bars: boolean, away: boolean): HTMLElement {
  const looks = [...LOOKS, ...(away ? [["away", "Away"] as const] : [])].map(([look, text]) => make("li", {}, make("i", { className: `key ${look}`, ariaHidden: "true" }), text));
  return make(
    "div", { className: "foot muted" },
    make("p", { textContent: "This shows the engagements you can open. Someone with an empty row can still be busy with others." }),
    ...(bars ? [make("ul", { className: "legend", ariaLabel: "What the bars look like" }, ...looks)] : []),
  );
}
