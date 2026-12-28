import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Severity } from "../src/protocol.ts";

// Small helpers for drawing. Titles, names and texts come from strangers, so
// everything goes in as text, never as HTML.

type Child = Node | string | null | false | undefined;
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.filter((c): c is Node | string => !!c));
  return element;
}
export function button(text: string, press: () => unknown, className = ""): HTMLButtonElement {
  const b = make("button", { type: "button", textContent: text, className });
  b.addEventListener("click", () => void press());
  return b;
}
export const link = (text: string, press: () => unknown) => button(text, press, "link");
export const failed = (e: unknown) => flawtrail.toast((e as Error).message, "error");
/** Nothing else can be pressed on it while it works. */
export async function busy(b: HTMLButtonElement, text: string, work: () => Promise<unknown>): Promise<void> {
  const before = b.textContent;
  b.disabled = true;
  b.textContent = text;
  try {
    await work();
  } catch (e) {
    failed(e);
  } finally {
    b.disabled = false;
    b.textContent = before;
  }
}

/** Something that nobody else has. `crypto.randomUUID` isn't there without HTTPS. */
export const mark = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

let names = 0;
/** A label over whatever is typed or chosen in. */
export function field<T extends HTMLElement>(label: string, input: T, hint = ""): HTMLDivElement {
  const id = (input.id ||= `field-${++names}`);
  const help = hint ? make("p", { className: "hint", id: `${id}-hint`, textContent: hint }) : null;
  if (help) input.setAttribute("aria-describedby", help.id);
  return make("div", { className: "field" }, make("label", { htmlFor: id, textContent: label }), input, help);
}
export function choose<T extends string>(options: readonly (readonly [value: T, label: string])[], value: T, change?: (value: T) => void): HTMLSelectElement {
  const s = make("select", {}, ...options.map(([v, label]) => make("option", { value: v, textContent: label })));
  s.value = value;
  if (change) s.addEventListener("change", () => change(s.value as T));
  return s;
}
/** Two or three choices side by side. */
export function pick<T extends string>(label: string, options: readonly (readonly [value: T, label: string])[], value: T, change: (value: T) => void): HTMLDivElement {
  const all = options.map(([v, text]) => {
    const b = button(text, () => {
      for (const x of all) x.ariaPressed = String(x === b);
      change(v);
    });
    b.ariaPressed = String(v === value);
    return b;
  });
  const group = make("div", { className: "switch" }, ...all);
  group.role = "group";
  group.ariaLabel = label;
  return group;
}
/** Asks once more in the same place, for what can't be undone. */
export function sure(text: string, question: string, yes: string, work: () => Promise<unknown>): HTMLSpanElement {
  const at = make("span", { className: "sure" });
  const ask = button(text, () => {
    const no = button("Cancel", () => (at.replaceChildren(ask), ask.focus()), "small");
    const go = button(yes, () => busy(go, "One moment…", work), "small danger");
    at.replaceChildren(make("span", { textContent: question }), go, no);
    no.focus();
  }, "small");
  at.append(ask);
  return at;
}

let language = "en-GB";
export const speak = (l: string) => void (language = l === "en" ? "en-GB" : l);
/** 6 January, and with the year when it isn't this one. */
export function day(at: string): string {
  const d = new Date(at.length === 10 ? `${at}T12:00:00` : at);
  return d.toLocaleDateString(language, { day: "numeric", month: "long", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
}
export const time = (at: string) => `${day(at)}, ${new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}`;
export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
export const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const SEVERITY: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
export const severityName = (s: Severity) => SEVERITY[s];
export const rating = (r: { severity: Severity | null; score?: number } | null, none: string) =>
  r?.severity ? make("span", { className: `severity ${r.severity}`, textContent: `${r.score === undefined ? "" : `${r.score.toFixed(1)} `}${SEVERITY[r.severity]}` }) : make("span", { className: "muted", textContent: none });
export const standing = (word: string, tone: string) => make("span", { className: `stands ${tone}`, textContent: word });
