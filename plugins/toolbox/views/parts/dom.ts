import { flawtrail } from "@flawtrail/plugin-kit/view";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** An element with text and children. Input only ever goes in as text. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export function button(text: string, press: () => void, label = ""): HTMLButtonElement {
  const b = make("button", { textContent: text });
  if (label) b.ariaLabel = label;
  b.addEventListener("click", press);
  return b;
}
export const copyButton = (what: string, text: () => string) => button("Copy", () => void flawtrail.copy(text()), `Copy ${what}`);

/** More than this makes the page slow, and nobody reads it here. */
const SHOWN = 20_000;
export function output(text: string): Node[] {
  const pre = make("pre", { textContent: text.slice(0, SHOWN), tabIndex: 0 });
  return text.length > SHOWN ? [pre, make("p", { className: "muted", textContent: `The first ${SHOWN} of ${text.length} characters. Copy takes all of them.` })] : [pre];
}

export function say(id: string, text: string, tone = ""): void {
  $(id).textContent = text;
  $(id).className = tone;
}
