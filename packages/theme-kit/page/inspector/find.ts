import { componentTitle, themeComponents, themeFilePath, type ThemeCode } from "@flawtrail/core";
import { compileTheme, type PageTrace, type RenderContext } from "@flawtrail/renderer";
import type { Link, Source } from "../../src/inspection";
import { tagsOf } from "./follow";

// Finds the elements of a report again. Each is known by its data-trace (packages/renderer/src/trace.ts);
// one block of a report can stand there twice, so its copy counts too.

/** What can be selected on the screen: the pages of a report, or a component by itself. */
export interface Surface {
  sheets: readonly HTMLElement[];
  ctx: RenderContext;
  /** How the pages came about. Null where there are no pages. */
  trace: readonly PageTrace[] | null;
}

const SELECTABLE = "[data-trace]";
export const idOf = (el: Element): string => el.getAttribute("data-trace") ?? "";
const copyOf = (el: Element): string => el.closest("[data-trace-copy]")?.getAttribute("data-trace-copy") ?? "";

/** The smallest one at a place that can be selected. */
export const selectableAt = (el: Element | null): HTMLElement | null => (el?.closest(".sk-doc") ? el.closest<HTMLElement>(SELECTABLE) : null);
export const sheetOf = (el: Element, { sheets }: Surface): HTMLElement | undefined => sheets.find((s) => s.contains(el));

const all = (selector: string, { sheets }: Surface): HTMLElement[] => sheets.flatMap((s) => [...(s.matches(selector) ? [s] : []), ...Array.from(s.querySelectorAll<HTMLElement>(selector))]);
/** Each element once: a block that was cut has its parts together. */
function instances(elements: HTMLElement[]): HTMLElement[][] {
  const found = new Map<string, HTMLElement[]>();
  for (const el of elements) {
    const key = `${copyOf(el)} ${idOf(el)}`;
    const parts = found.get(key);
    if (parts) parts.push(el);
    else found.set(key, [el]);
  }
  return [...found.values()];
}
const withId = (id: string, on: Surface) => instances(all(`[data-trace="${CSS.escape(id)}"]`, on));

/** The same element on every page that it goes over. */
export const partsOf = (el: Element, on: Surface): HTMLElement[] => withId(idOf(el), on).find((parts) => parts.includes(el as HTMLElement)) ?? [];

/** What an element is asked for with: its id, and which one it is when there are equal ones. */
export function refOf(el: Element, on: Surface): string {
  const nth = withId(idOf(el), on).findIndex((parts) => parts.includes(el as HTMLElement));
  return nth > 0 ? `${idOf(el)} *${nth}` : idOf(el);
}
export function byRef(ref: string, on: Surface): HTMLElement[] {
  const [, id = "", nth] = /^(.*?)(?: \*(\d+))?$/s.exec(ref) ?? [];
  const found = withId(id, on);
  return found[Number(nth ?? 0)] ?? found[0] ?? [];
}

// --- the theme's files -------------------------------------------------------------

/** A word of an id that says where in a template something was written: `finding:12.5~0.3`. */
const WRITTEN = /^(.+):(\d+)\.(\d+)(?:~[\d.]+)?$/;
export const words = (id: string): string[] => id.split(" ");
export interface Written {
  /** `finding:12.5`: the same for each turn of a loop. */
  key: string;
  source: Source;
}
export function writtenAt(word: string | undefined): Written | null {
  const [, file, line, column] = WRITTEN.exec(word ?? "") ?? [];
  return file ? { key: `${file}:${line}.${column}`, source: { file: themeFilePath(file), line: Number(line), column: Number(column) } } : null;
}

/** The file that draws this component, when the theme has one. */
export function componentSource(name: string | undefined, code: ThemeCode | null | undefined): Source | null {
  const own = name ? themeComponents(code).find((c) => c.tag === name) : undefined;
  return own ? { file: `components/${own.name}.vue`, line: 1, column: 1 } : null;
}
export const isComponent = (el: Element): boolean => el.matches(".sk-cmp[data-name]");

/** Where this very element is written. Null when Flawtrail draws it. */
export function sourceOf(el: Element, { ctx }: Surface): Source | null {
  return writtenAt(words(idOf(el)).at(-1))?.source ?? (isComponent(el) ? componentSource((el as HTMLElement).dataset.name, ctx.tokens.code) : null);
}

/** For what Flawtrail draws itself: the nearest place in the theme around it. */
export function nearestSource(el: Element, on: Surface): { source: Source; el: HTMLElement | null } | null {
  let around = el.parentElement?.closest<HTMLElement>(SELECTABLE) ?? null;
  while (around && !sourceOf(around, on)) around = around.parentElement?.closest<HTMLElement>(SELECTABLE) ?? null;
  // A tag like <report-rich> has no element of its own, but what it drew says so.
  const said = words(idOf(el));
  const last = said.findLastIndex((w) => WRITTEN.test(w));
  const at = writtenAt(said[last]);
  if (at && !(around && idOf(around).startsWith(said.slice(0, last + 1).join(" ")))) return { source: at.source, el: around };
  return around ? { source: sourceOf(around, on)!, el: around } : null;
}

/** All that the same tag of a template drew, in the order of the report. */
export function sameLine(el: Element, on: Surface): HTMLElement[][] {
  const at = writtenAt(words(idOf(el)).at(-1));
  if (!at) return isComponent(el) ? instances(all(`.sk-cmp[data-name="${CSS.escape((el as HTMLElement).dataset.name!)}"]`, on).filter((e) => !writtenAt(words(idOf(e)).at(-1)))) : [];
  return instances(all(`[data-trace*="${CSS.escape(at.key)}"]`, on).filter((e) => writtenAt(words(idOf(e)).at(-1))?.key === at.key));
}

/** What a line of the theme draws: the tag that begins on it, or else the smallest one that it is in. */
export function byLine(file: string, line: number, on: Surface): HTMLElement[] {
  const { code } = on.ctx.tokens;
  if (!code) return [];
  const ends = new Map<string, number>();
  for (const [name, program] of Object.entries(compileTheme(code).programs)) if (themeFilePath(name) === file) for (const t of tagsOf(program)) ends.set(`${name}:${t.at}`, t.to);
  let best: { el: HTMLElement; source: Source } | undefined;
  for (const el of all(SELECTABLE, on)) {
    const at = writtenAt(words(idOf(el)).at(-1));
    if (!at || at.source.file !== file || at.source.line > line || ends.get(at.key)! < line) continue;
    const [{ source }, was] = [at, best?.source];
    // Of two that begin on the line itself the first, and of two around it the inner one.
    if (!was || source.line > was.line || (source.line === was.line && (source.line === line ? source.column < was.column : source.column > was.column))) best = { el, source };
  }
  return best ? partsOf(best.el, on) : [];
}

// --- names ------------------------------------------------------------------------

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** What it says, with a space where the page has one: between two cells, and after a number that has a margin. */
export function wordsIn(el: Element, max = 80): string {
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const apart = (e: Element | null): boolean => {
    if (!e || e === el) return false;
    const css = getComputedStyle(e);
    return css.display !== "inline" || [css.marginLeft, css.marginRight, css.paddingLeft, css.paddingRight].some((s) => parseFloat(s) > 0);
  };
  let said = "";
  let before: Element | null = null;
  while (texts.nextNode() && said.length <= max) {
    const { data, parentElement } = texts.currentNode as Text;
    if (before !== parentElement && (apart(before) || apart(parentElement))) said += " ";
    said = (said + data).replace(/\s+/g, " ").trimStart();
    before = parentElement;
  }
  return cut(said.trim(), max);
}

/** `severity-summary` for a component, `.chart` by its own class, or `h2`. */
export function nameOf(el: Element): string {
  if (isComponent(el)) return componentTitle((el as HTMLElement).dataset.name!);
  // By the tag that somebody writes for it.
  const own = writtenAt(words(idOf(el)).at(-1));
  if (el.matches(".sk-page")) return own ? "report-page" : "page";
  if (own && el.matches(".sk-page-body > .sk-prose:first-child")) return "report-flow";
  const classes = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
  const name = classes.find((c) => !c.startsWith("sk-")) ?? classes[0];
  return cut(name ? `.${name}` : el.tagName.toLowerCase(), 80);
}
export const linkTo = (el: Element, on: Surface): Link => ({ ref: refOf(el, on), name: nameOf(el) });

/** In a sentence. */
export function called(el: Element): string {
  if (isComponent(el)) return `The ${nameOf(el)} component`;
  const what = /^H[1-6]$/.test(el.tagName) ? "The heading" : { TR: "The row", P: "The paragraph", LI: "The point", IMG: "The picture", TABLE: "The table", UL: "The list", OL: "The list", PRE: "The code" }[el.tagName];
  const says = what && !/^(?:TABLE|[UO]L|PRE)$/.test(el.tagName) && wordsIn(el, 40);
  return what ? (says ? `${what} “${says}”` : what) : nameOf(el);
}
