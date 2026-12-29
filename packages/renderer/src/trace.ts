import { markRaw } from "vue";
import type { RenderContext } from "./context";
import type { Expr } from "./custom/expr";
import type { PageKind } from "./layout/paginate";

// Where the parts of a page come from, for who works on a theme and points at one: the line
// it was written on, what was known there, and what the paginator decided about it. Only the
// theme kit asks for this. For everybody else ctx.trace is null, and pages are made without
// any of it.
//
// An element is known by its data-trace. That is an attribute because blocks are cloned, cut
// and kept from one layout to the next, and nothing else of an element survives that. It says
// how the element came about, a word for each step:
//
//   k3x9ab               a block of the document, by what it says: it is the same one elsewhere
//   header@4             what a theme draws around page 4
//   #1.p0q8zz            a component in the text
//   finding:12.5~0.3     the template, the line and column, and the turns of the loops there
//   >7                   the seventh part that Flawtrail draws itself in the one before

/** One time round a v-for. */
export interface Turn {
  /** The names it gives, with what they are this time. */
  names: [name: string, value: unknown][];
  /** Counts from 0. */
  n: number;
  of: number;
}

/** What was known where something was drawn. */
export interface Drawn {
  /** The component or template that it stands for, and what that was given. */
  component?: { name: string; values: Record<string, unknown> };
  /** The loops around it in its template, the outermost first. */
  turns: readonly Turn[];
  /** What its expressions read, by how they say it. Worked out when somebody asks. */
  values: () => [name: string, value: unknown][];
}

export interface Trace {
  /** What is drawn now, in the words above. */
  at: string;
  drawn: Map<string, Drawn>;
}

// Not for Vue to look into: there is a lot in it, and nothing on the page depends on it.
export const newTrace = (): Trace => markRaw({ at: "", drawn: new Map() });

/** The same context, for what is drawn in the element with this id. */
export const inside = (ctx: RenderContext, id: string | undefined): RenderContext => (ctx.trace && id ? { ...ctx, trace: markRaw({ ...ctx.trace, at: id }) } : ctx);

/** The next word of an id. */
export const step = (trace: Trace, word: string): string => (trace.at ? `${trace.at} ${word}` : word);

/** Short, and another one for another text. */
export function hash(s: string): string {
  let n = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 0x01000193);
  return (n >>> 0).toString(36);
}

/** `finding.cvss.score` as somebody wrote it, or null when something in it is worked out. */
function pathOf(e: Expr): string | null {
  if (e.k === "id") return e.n;
  if (e.k === "chain") return pathOf(e.e);
  if (e.k !== "mem" || typeof e.p !== "string" || e.c) return null;
  const of = pathOf(e.o);
  return of && `${of}.${e.p}`;
}

/** What expressions read from around them: not the names they give themselves. */
export function namesRead(list: (Expr | null)[]): Map<string, Expr> {
  const out = new Map<string, Expr>();
  const visit = (e: Expr, own: readonly string[]): void => {
    const path = pathOf(e);
    if (path) return void (own.includes(path.split(".")[0]!) || out.set(path, e));
    switch (e.k) {
      case "mem":
        visit(e.o, own);
        if (typeof e.p !== "string") visit(e.p, own);
        return;
      case "call":
        // A helper by its name, or a method of what stands before it.
        if (e.f.k === "mem") visit(e.f.o, own);
        return e.a.forEach((a) => visit(a, own));
      case "chain":
        return visit(e.e, own);
      case "arr":
        return e.items.forEach((x) => visit(x, own));
      case "obj":
        return e.props.forEach((p) => (typeof p.key !== "string" && visit(p.key, own), visit(p.v, own)));
      case "un":
        return visit(e.a, own);
      case "bin":
      case "log":
        return visit(e.l, own), visit(e.r, own);
      case "cond":
        return [e.t, e.y, e.n].forEach((x) => visit(x, own));
      case "tpl":
        return e.e.forEach((x) => visit(x, own));
      case "arrow":
        return visit(e.b, [...own, ...e.ps]);
    }
  };
  for (const e of list) if (e) visit(e, []);
  return out;
}

// --- the parts that Flawtrail draws ----------------------------------------------

const PARTS = "p, ul, ol, li, div, figure, figcaption, table, caption, thead, tbody, tfoot, tr, th, td, pre, blockquote, h1, h2, h3, h4, h5, h6, hr, aside, dl, dt, dd, section, img, svg, [class*='sk-']";
/** The element that only holds what a component draws, for its CSS. */
const HOLDER = ".sk-cmp > .sk-custom";
let copies = 0;

/**
 * Gives an id to what no template drew in a copy of a block, before it is cut: every piece of
 * it has the same one then. Pieces of one copy also have the number of that copy.
 */
export function numberParts(copy: Element, id: string, name = String(++copies)) {
  copy.setAttribute("data-trace-copy", name);
  const counts = new Map<string, number>();
  const visit = (el: Element, around: string) => {
    const own = el.getAttribute("data-trace");
    if (!own && el.matches(PARTS) && !el.matches(HOLDER)) {
      const n = (counts.get(around) ?? 0) + 1;
      counts.set(around, n);
      el.setAttribute("data-trace", `${around} >${n}`);
    }
    // A drawing is one thing, unless a template drew it.
    if (el.tagName !== "svg") for (const child of Array.from(el.children)) visit(child, own ?? around);
  };
  if (!copy.hasAttribute("data-trace")) copy.setAttribute("data-trace", id);
  visit(copy, copy.getAttribute("data-trace")!);
}

// --- what the paginator decided --------------------------------------------------

/** The id of an element, or of the nearest one around it that has one. */
export const idOf = (el: Element): string => el.closest("[data-trace]")?.getAttribute("data-trace") ?? "";

/**
 * Why a block stays in one piece. The first ones are what it is; then: it begins where the
 * page ends, it is a table without the element around it that lets it be cut, a finding's
 * facts, one row would be alone, no line or no block in a cell fits, there is nothing in it
 * to cut, what is in it fits and its padding or border doesn't, its first part doesn't fit,
 * only headings would stay.
 */
export type Whole = "heading" | "figure" | "rule" | "picture" | "component" | "entry" | "marked" | "edge" | "table" | "facts" | "row" | "text" | "empty" | "frame" | "first" | "headings";

/** How tall something is, and how much of the page was left from its top edge, in CSS pixels. */
export interface Overrun {
  id: string;
  needs: number;
  room: number;
}
/** What became of a block that went past the end of the page. `inner` is about the part of it that did. */
export type Fate =
  | { did: "move"; whole: Whole; /** What went to the next page together with it: headings, or another row. */ along: string[]; inner?: Moved }
  | { did: "split"; at: "text" | "lines" | "rows" | "cells" | "blocks"; inner?: Moved };
export type Moved = Fate & Overrun;

/** One thing that the paginator did, at the end of a page or to a block on it. */
export type Decision =
  | Moved
  /** A page break in the report or the theme. */
  | { did: "break"; id: string }
  /** The theme starts a page with each H1. */
  | { did: "h1"; id: string }
  /** Made smaller, as a whole or only its picture: it is alone on the page and still too tall. */
  | ({ did: "scale"; to: number; picture: boolean } & Overrun)
  /** Too tall for any page, and there was no way to make it fit. */
  | ({ did: "over" } & Overrun)
  /** The title of a cover with a word that was wider than its line. Letters in CSS pixels. */
  | { did: "title"; id: string; from: number; to: number };

/** How one page came about. */
export interface PageTrace {
  /** The cover, contents, text or page of the theme that begins with it. */
  begins?: PageKind;
  decisions: Decision[];
}
