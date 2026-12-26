import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Engagement } from "../../src/engagements.ts";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** An element with text and children. A title can hold anything, so it only ever goes in as text. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export function button(props: Partial<HTMLButtonElement>, press: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const b = make("button", props, ...children);
  b.addEventListener("click", press);
  return b;
}
/** `key` finds it again after the page around it was drawn anew. */
export function opens(e: Engagement, key: string, props: Partial<HTMLButtonElement>, ...children: (Node | string)[]): HTMLButtonElement {
  const b = button(props, () => flawtrail.open(`/engagements/${encodeURIComponent(e.id)}`), ...children);
  b.dataset.key = key;
  return b;
}

type Assign = { engagement?: string; person?: string };
/** Opens Flawtrail's window for the team and dates of an engagement. `planning.ts` says what happens when something was saved. */
export const assigning = { saved: () => {} };
export function assigns(o: Assign, key: string, props: Partial<HTMLButtonElement>, ...children: (Node | string)[]): HTMLButtonElement {
  const open = () => flawtrail.assign(o).then((saved) => saved && assigning.saved(), (e: Error) => flawtrail.toast(e.message, "error"));
  const b = button(props, () => void open(), ...children);
  b.dataset.key = key;
  return b;
}

const DRAWINGS = {
  assign: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M19 8v6M22 11h-6",
  away: "M16 2v3M2 2l20 20M21 9h-5.5M3 9h6M3.586 3.586A2 2 0 0 0 3 5v14a2 2 0 0 0 2 2h14a2 2 0 0 0 1.414-.586M8.656 3H19a2 2 0 0 1 2 2v10.344",
  left: "m15 18-6-6 6-6",
  right: "m9 18 6-6-6-6",
  talk: "M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3m4 18 5-5 5 5",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41",
  warning: "m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3M12 9v4m0 4h.01",
};
/** Lucide's drawings, as in the rest of Flawtrail. Words always stand beside them. */
export function icon(name: keyof typeof DRAWINGS): SVGElement {
  const make = (tag: string, props: Record<string, string>) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(props)) element.setAttribute(key, value);
    return element;
  };
  const svg = make("svg", { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" }) as SVGElement;
  svg.append(make("path", { d: DRAWINGS[name] }));
  return svg;
}
/** Beside the title of somebody's time away. */
export const awayIcon = (kind: string): SVGElement => icon(kind === "holiday" ? "sun" : "talk");
