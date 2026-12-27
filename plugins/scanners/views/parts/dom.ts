// Everything on this screen comes from somebody's file, so it only ever goes in as text.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export function button(textContent: string, press: () => unknown, props: Partial<HTMLButtonElement> = {}): HTMLButtonElement {
  const b = make("button", { type: "button", textContent, ...props });
  b.addEventListener("click", () => void press());
  return b;
}

export type Option = [value: string, label: string];
/** `options`: plain ones, or groups with a heading. */
export function select(label: string, value: string, options: (Option | { group: string; options: Option[] })[], change: (value: string) => void): HTMLSelectElement {
  const one = ([v, text]: Option) => make("option", { value: v, textContent: text, selected: v === value });
  const s = make("select", { ariaLabel: label }, ...options.map((o) => (Array.isArray(o) ? one(o) : make("optgroup", { label: o.group }, ...o.options.map(one)))));
  s.addEventListener("change", () => change(s.value));
  return s;
}

/** A box or circle to tick, with its text beside it. */
export function tick(type: "checkbox" | "radio", text: string, checked: boolean, change: (on: boolean) => void, o: { name?: string; about?: string; disabled?: boolean } = {}): HTMLLabelElement {
  const input = make("input", { type, checked, disabled: o.disabled ?? false, name: o.name ?? "" });
  input.addEventListener("change", () => change(input.checked));
  return make("label", { className: "tick" }, input, make("span", {}, text, ...(o.about ? [make("small", { textContent: o.about })] : [])));
}

export function fail(error?: unknown) {
  $("error").textContent = error ? (error as Error).message : "";
  $("error").hidden = !error;
  if (error) $("error").scrollIntoView({ block: "nearest" });
}
/** Runs it with the button switched off, and says what went wrong. */
export async function busy(b: HTMLButtonElement, work: () => Promise<void>) {
  fail();
  b.disabled = true;
  await work().catch(fail);
  b.disabled = false;
}
