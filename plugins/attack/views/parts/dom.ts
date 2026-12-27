import { flawtrail } from "@flawtrail/plugin-kit/view";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** An element with text and children. A title can hold anything, so it only ever goes in as text. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export function button(textContent: string, press: (b: HTMLButtonElement) => void, props: Partial<HTMLButtonElement> = {}): HTMLButtonElement {
  const b = make("button", { textContent, ...props });
  b.addEventListener("click", () => press(b));
  return b;
}
/** Looks like a link and opens a page of Flawtrail, or MITRE's after a question. */
export const link = (text: string, href: string, props: Partial<HTMLButtonElement> = {}) => button(text, () => flawtrail.open(href), { className: "link", ...props });

export function fail(message: string) {
  $("error").textContent = message;
  $("error").hidden = !message;
}
/** Runs it with the button switched off, and says what went wrong. */
export async function busy(b: HTMLButtonElement, work: () => Promise<void>) {
  fail("");
  b.disabled = true;
  try {
    await work();
  } catch (e) {
    fail((e as Error).message);
  }
  b.disabled = false;
}

export const some = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
