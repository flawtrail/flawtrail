import type { RenderContext } from "../context";
import { idOf, numberParts, type Decision, type Fate, type Moved, type PageTrace, type Whole } from "../trace";
import { chromeBar } from "./chrome";
import { breathe } from "./steps";
import { watermarkText } from "./watermark";

// The paginator. Rendered blocks are cloned into fixed-size page boxes in an
// offscreen staging area; a block that overflows is split where the content
// allows it:
//   paragraphs  at the last word that fits (DOM Range, inline marks kept)
//   code        at a line boundary
//   lists       by item (ordered lists continue their numbering)
//   tables      by row, repeating the header row; a finding's facts stay in
//               one piece, and no row ends up alone on the next page
//   quotes, callouts, list items: by child block
// Headings (and labels marked data-keep) keep with the next block. Figures
// and components never split (a figure taller than a page is scaled to fit),
// except components marked data-flow — generated report content such as a
// finding's write-up or the findings table — which split between their
// blocks like any container. Explicit page breaks and the theme's "H1 starts
// a new page" are honoured. Page chrome is added once the
// total page count is known, then the contents page numbers are filled in.
//
// On a screen this goes in short steps with rests between them, so that a key
// or a click is answered at once. A live preview shows the pages that are ready
// while the rest are on their way, and keeps the ones whose blocks are the same
// as last time.

/** "page" is a fixed page a theme places between the others, such as a contact page. */
export type PageKind = "cover" | "toc" | "body" | "page";

export interface PageInfo {
  index: number;
  kind: PageKind;
  /** Displayed page number, null when the page isn't numbered (cover). */
  number: number | null;
  /** Count of numbered pages, for {pages}. Null while they are still being laid out for the first time. */
  total: number | null;
}

export interface PaginateInput {
  ctx: RenderContext;
  /** The themed root (.sk-doc) — staging copies its variables. */
  root: HTMLElement;
  parts: DocumentPart[];
  /** The block of the document that has this place in it. Null when nothing is printed for it. */
  block?: (index: number) => Promise<HTMLElement | null>;
  /** Theme templates for page furniture; undefined where the built-in one applies. */
  furniture?: (name: "header" | "footer" | "background", info: PageInfo) => Node[] | undefined;
  /** Whether nobody waits for these pages any more. Without it they are laid out in one go. */
  dropped?: () => boolean;
  live?: LivePages;
}

export interface LivePages {
  kept: KeptPages;
  /** What the pages say. The furniture of a theme can show any of it. */
  doc: unknown;
  /** Puts these pages on the screen. Until `all` of them are there, what follows them stays as it was. */
  show: (pages: HTMLElement[], all: boolean) => void;
}

/** The pages of the last layout. */
export class KeptPages {
  look = "";
  runs = new Map<string, Run[]>();
  total: number | null = null;
  /** Goes up when the furniture can look different. */
  drawing = 0;
  drawnFor: unknown[] = [];
}

/** In place of a block of the document, where the source has it. */
export const BLOCK_PLACE = "data-flawtrail-block";

/**
 * The document in order: whole pages (a cover) and runs of blocks laid out
 * over as many pages as they need.
 */
export type DocumentPart =
  | { type: "sheet"; kind: "cover" | "page"; el: HTMLElement }
  | { type: "flow"; kind: "toc" | "body"; blocks: HTMLElement[]; className?: string; style?: string; /** What the trace says about it (trace.ts), for the element on each page. */ trace?: Record<string, string> };

/** Read the parts from a rendered source: `data-sheet` and `data-flow-src` mark them. */
export function documentParts(source: HTMLElement): DocumentPart[] {
  return (Array.from(source.children) as HTMLElement[]).flatMap((el): DocumentPart[] => {
    if (el.dataset.sheet) return [{ type: "sheet", kind: el.dataset.sheet === "cover" ? "cover" : "page", el }];
    if (!el.dataset.flowSrc) return [];
    const className = Array.from(el.classList).filter((c) => c !== "sk-prose").join(" ");
    const { from, trace } = el.dataset;
    return [{ type: "flow", kind: el.dataset.flowSrc === "toc" ? "toc" : "body", blocks: Array.from(el.children) as HTMLElement[], className, style: el.getAttribute("style") ?? "", trace: from && trace ? { from, trace } : undefined }];
  });
}

export interface PaginateResult {
  pages: HTMLElement[];
  /** Heading id → displayed page number. */
  headingPages: Record<string, number>;
  /** How each page came about, when the context has a trace. */
  trace?: PageTrace[];
}

const BLOCK_TAGS = new Set(["P", "UL", "OL", "LI", "DIV", "FIGURE", "TABLE", "PRE", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "ASIDE", "DL", "SECTION"]);
const EPS = 0.75;

/** Headings and labels: never split, never left alone at the bottom of a page. */
function isHeading(el: Element): boolean {
  return /^H[1-6]$/.test(el.tagName) || el.classList.contains("sk-toc-title") || el.hasAttribute("data-keep");
}

/** What makes a block one that is never split, or null. */
function atomic(el: Element): Whole | null {
  if (isHeading(el)) return "heading";
  if (el.tagName === "FIGURE") return "figure";
  if (el.tagName === "HR") return "rule";
  if (el.tagName === "IMG") return "picture";
  if (el.classList.contains("sk-cmp") && !el.hasAttribute("data-flow")) return "component";
  if (el.classList.contains("sk-toc-entry")) return "entry";
  return el.hasAttribute("data-atom") ? "marked" : null;
}

function hasBlockChildren(el: Element): boolean {
  for (const c of Array.from(el.children)) if (BLOCK_TAGS.has(c.tagName)) return true;
  return false;
}

function bottomOf(el: Element): number {
  return el.getBoundingClientRect().bottom;
}

function px(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** The limit for an element's children: its own bottom padding and border must fit too. */
function innerLimit(el: HTMLElement, limit: number): number {
  const cs = getComputedStyle(el);
  return limit - px(cs.paddingBottom) - px(cs.borderBottomWidth);
}

function markSplit(head: HTMLElement, tail: HTMLElement) {
  head.dataset.split = head.dataset.split === "tail" ? "mid" : "head";
  tail.dataset.split = "tail";
  tail.removeAttribute("id");
}

/** Hears what became of a block, when somebody wants to know. */
type Said = (fate: Fate) => void;

/** Nothing of a block stays on the page. */
function stays(said: Said | undefined, whole: Whole, inner?: Moved): null {
  said?.({ did: "move", whole, along: [], inner });
  return null;
}

// --- text -------------------------------------------------------------------

interface TextIndex {
  nodes: Text[];
  starts: number[];
  length: number;
}

function indexText(el: HTMLElement): TextIndex {
  const nodes: Text[] = [];
  const starts: number[] = [];
  let length = 0;
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (t.parentElement?.closest("[data-atom]") && t.parentElement.closest("[data-atom]") !== el) continue;
    if (!t.data.length) continue;
    nodes.push(t);
    starts.push(length);
    length += t.data.length;
  }
  return { nodes, starts, length };
}

function locate(ix: TextIndex, g: number): { node: Text; offset: number } {
  let lo = 0;
  let hi = ix.nodes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ix.starts[mid]! <= g) lo = mid;
    else hi = mid - 1;
  }
  return { node: ix.nodes[lo]!, offset: g - ix.starts[lo]! };
}

function charAt(ix: TextIndex, g: number): string {
  const { node, offset } = locate(ix, g);
  return node.data[offset] ?? "";
}

/** Bottom of the glyph at g, skipping collapsed (zero-size) characters forwards. */
function charBottom(ix: TextIndex, g: number, range: Range): number {
  for (let i = g; i < Math.min(ix.length, g + 8); i++) {
    const { node, offset } = locate(ix, i);
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    const r = range.getBoundingClientRect();
    if (r.height > 0) return r.bottom;
  }
  return -Infinity;
}

function splitText(el: HTMLElement, limit: number, boundary: RegExp, said?: Said): HTMLElement | null {
  const ix = indexText(el);
  if (!ix.length) return stays(said, "empty");
  const range = el.ownerDocument.createRange();
  // First character whose line ends below the limit.
  let lo = 0;
  let hi = ix.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (charBottom(ix, mid, range) > limit + EPS) hi = mid;
    else lo = mid + 1;
  }
  let pos = lo;
  if (pos >= ix.length) return stays(said, "frame");
  // Back up to a break opportunity so no word is cut.
  while (pos > 0 && !boundary.test(charAt(ix, pos - 1))) pos--;
  if (pos <= 0) return stays(said, "text");
  const { node, offset } = locate(ix, pos);
  range.setStart(node, offset);
  range.setEnd(el, el.childNodes.length);
  const frag = range.extractContents();
  const tail = el.cloneNode(false) as HTMLElement;
  tail.append(frag);
  trimStart(tail, el.tagName === "PRE");
  markSplit(el, tail);
  said?.({ did: "split", at: el.tagName === "PRE" ? "lines" : "text" });
  return tail;
}

/** Drops the whitespace left at the cut; in code only the line break, so indentation survives. */
function trimStart(el: HTMLElement, keepIndent = false) {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode() as Text | null;
  if (first) first.data = first.data.replace(keepIndent ? /^\n+/ : /^[ \t\n]+/, "");
}

// --- containers ----------------------------------------------------------------

function splitChildren(el: HTMLElement, limit: number, said?: Said): HTMLElement | null {
  const kids = Array.from(el.children) as HTMLElement[];
  const lim = innerLimit(el, limit);
  const idx = kids.findIndex((k) => bottomOf(k) > lim + EPS);
  if (idx < 0) return stays(said, "frame");
  let inner: Moved | undefined;
  const childTail = splitElement(kids[idx]!, lim, said && ((m) => (inner = m)));
  let moveFrom: number;
  const tail = el.cloneNode(false) as HTMLElement;
  if (childTail) {
    moveFrom = idx + 1;
    tail.append(childTail);
  } else {
    moveFrom = idx;
    // A heading left at the bottom goes with what follows it; if only
    // headings would stay, the whole element moves.
    while (moveFrom > 0 && isHeading(kids[moveFrom - 1]!)) moveFrom--;
    if (inner?.did === "move") inner.along = kids.slice(moveFrom, idx).map(idOf);
    if (moveFrom === 0) return stays(said, idx ? "headings" : "first", inner);
  }
  for (const k of kids.slice(moveFrom)) tail.append(k);
  if (el.tagName === "OL") {
    const start = Number((el as HTMLOListElement).getAttribute("start") ?? 1);
    const kept = el.children.length - (childTail ? 1 : 0);
    tail.setAttribute("start", String(start + kept));
  }
  markSplit(el, tail);
  said?.({ did: "split", at: "blocks", inner });
  return tail;
}

/** A row too tall for any page, cut between the blocks in its cells (a long list of affected hosts). */
function splitRow(row: HTMLTableRowElement, limit: number): HTMLTableRowElement | null {
  // Where each cell is cut, before anything moves: one that can't be keeps the whole row together.
  const cells = Array.from(row.cells, (cell) => {
    const lim = innerLimit(cell, limit);
    const blocks = Array.from(cell.children) as HTMLElement[];
    return { cell, blocks, from: blocks.findIndex((b) => bottomOf(b) > lim + EPS) };
  });
  if (cells.some((c) => c.from === 0) || !cells.some((c) => c.from > 0)) return null;
  const tail = row.cloneNode(false) as HTMLTableRowElement;
  for (const { cell, blocks, from } of cells) {
    // The row's label is repeated; a cell that fits leaves an empty one behind.
    const rest = cell.cloneNode(from < 0 && cell.tagName === "TH") as HTMLElement;
    if (from > 0) rest.append(...blocks.slice(from));
    tail.append(rest);
  }
  return tail;
}

function splitTable(wrap: HTMLElement, limit: number, said?: Said): HTMLElement | null {
  const table = wrap.querySelector("table");
  const tbody = table?.tBodies[0];
  if (!table || !tbody) return stays(said, "table");
  const rows = Array.from(tbody.rows);
  const lim = innerLimit(wrap, limit);
  let idx = rows.findIndex((r) => bottomOf(r) > lim + EPS);
  if (idx < 0) return stays(said, "frame");
  const pageHeight = wrap.closest(".sk-page-body")?.getBoundingClientRect().height ?? Infinity;
  // A finding's facts read as one block, unless that would leave half a page empty.
  if (wrap.classList.contains("sk-c-finding-meta") && wrap.getBoundingClientRect().height < pageHeight / 2) return stays(said, "facts");
  const inner: Moved | undefined = said && { did: "move", whole: "row", along: [], ...overrun(rows[idx]!, lim) };
  const rowTail = rows[idx]!.getBoundingClientRect().height > pageHeight / 2 ? splitRow(rows[idx]!, lim) : null;
  if (!rowTail) {
    // Never leave a lone row behind (or carry a header with no rows), nor send one ahead.
    if (idx === 0 || (idx === 1 && rows.length > 3)) return stays(said, idx ? "row" : "first", inner);
    if (idx === rows.length - 1 && idx > 2) {
      idx--;
      inner?.along.push(idOf(rows[idx]!));
    }
  }
  const tailWrap = wrap.cloneNode(false) as HTMLElement;
  const tailTable = table.cloneNode(false) as HTMLTableElement;
  const colgroup = table.querySelector("colgroup");
  if (colgroup) tailTable.append(colgroup.cloneNode(true));
  if (table.tHead) tailTable.append(table.tHead.cloneNode(true));
  const tailBody = tbody.cloneNode(false) as HTMLTableSectionElement;
  if (rowTail) tailBody.append(rowTail);
  tailBody.append(...rows.slice(rowTail ? idx + 1 : idx));
  tailTable.append(tailBody);
  if (table.tFoot) tailTable.append(table.tFoot);
  tailWrap.append(tailTable);
  markSplit(wrap, tailWrap);
  said?.({ did: "split", at: "rows", inner: inner && rowTail ? { ...inner, did: "split", at: "cells", inner: undefined } : inner });
  return tailWrap;
}

const overrun = (el: Element, limit: number, { top, height } = el.getBoundingClientRect()) => ({ id: idOf(el), needs: height, room: Math.max(limit - top, 0) });

/** Keep the part of el that fits above `limit`; return the rest, or null when nothing fits. `tell` hears why. */
function splitElement(el: HTMLElement, limit: number, tell?: (m: Moved) => void): HTMLElement | null {
  const rect = el.getBoundingClientRect();
  // Measured before anything moves.
  const over = tell && overrun(el, limit, rect);
  const said: Said | undefined = tell && ((fate) => tell({ ...fate, ...over! }));
  if (rect.top >= limit - 4) return stays(said, "edge");
  const whole = atomic(el);
  if (whole) return stays(said, whole);
  if (el.tagName === "PRE") return splitText(el, innerLimit(el, limit), /\n/, said);
  if (el.classList.contains("sk-table-wrap") || el.classList.contains("tableWrapper")) return splitTable(el, limit, said);
  if (el.tagName === "TABLE") return stays(said, "table");
  if (el.tagName === "P" || !hasBlockChildren(el)) return splitText(el, limit, /[\s­‐-—/]/, said);
  return splitChildren(el, limit, said);
}

/** An unsplittable block taller than a whole page: scale it down. */
function forceFit(el: HTMLElement, { bottom, height: available }: { bottom: number; height: number }, tell?: (d: Decision) => void) {
  const h = el.getBoundingClientRect().height;
  if (h <= available + EPS) return tell?.({ did: "over", ...overrun(el, bottom) });
  const over = tell && { id: idOf(el), needs: h, room: available };
  if (el.tagName === "FIGURE") {
    const img = el.querySelector("img");
    const cap = el.querySelector("figcaption");
    if (img) {
      const capH = cap ? cap.getBoundingClientRect().height + 10 : 0;
      img.style.maxHeight = `${Math.max(available - capH - 2, 40)}px`;
      img.style.width = "auto";
      img.style.maxWidth = "100%";
      img.style.marginInline = "auto";
      return tell?.({ did: "scale", picture: true, to: el.getBoundingClientRect().height / h, ...over! });
    }
  }
  if (!atomic(el)) return tell?.({ did: "over", ...over! });
  const ratio = Math.floor(Math.max(available / h, 0.25) * 1000) / 1000;
  el.style.setProperty("zoom", String(ratio));
  tell?.({ did: "scale", picture: false, to: ratio, ...over! });
}

/** The title of a cover gets no smaller than this, 12 pt: below that it is no larger than the text of a report. */
const SMALLEST_TITLE = 16;

/** From the first letter to the last on the widest line. */
function textWidth(el: HTMLElement): number {
  const doc = el.ownerDocument;
  const range = doc.createRange();
  const texts = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = Infinity;
  let right = -Infinity;
  while (texts.nextNode()) {
    range.selectNodeContents(texts.currentNode);
    for (const r of Array.from(range.getClientRects())) {
      if (!r.width) continue;
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
    }
  }
  return Math.max(right - left, 0);
}

/**
 * A title with a word that is wider than its line: a browser cuts the word anywhere, without
 * a hyphen, so the letters get smaller until it fits. A word that has a hyphen isn't cut.
 */
async function fitTitle(el: HTMLElement) {
  const css = getComputedStyle(el);
  const setStyle = (style: string | null) => {
    // Set first in any case: Chrome leaves style="" when it removes one that it hasn't written out yet.
    el.setAttribute("style", style ?? "");
    if (style === null) el.removeAttribute("style");
  };
  // Other letters than the usual ones have a file of their own, which nothing has asked for yet.
  await el.ownerDocument.fonts?.load(`${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`, el.textContent ?? "").catch(() => undefined);
  const room = el.getBoundingClientRect().width - px(css.paddingLeft) - px(css.paddingRight) - px(css.borderLeftWidth) - px(css.borderRightWidth);
  if (room <= 0) return;

  /** How wide it is with whole words, or 0 when none is cut. */
  const uncut = () => {
    const now = textWidth(el);
    const style = el.getAttribute("style");
    if (css.wordBreak === "break-word") el.style.wordBreak = "normal";
    el.style.overflowWrap = "normal";
    const whole = textWidth(el);
    setStyle(style);
    return whole > now + EPS ? whole : 0;
  };
  const own = el.getAttribute("style");
  let before = Infinity;
  // More than once, because some fonts have other shapes in other sizes.
  for (let i = 0; i < 4; i++) {
    const wide = uncut();
    if (!wide) return;
    // Its size is set somewhere else, such as on an element in it.
    if (wide >= before) return setStyle(own);
    before = wide;
    const size = px(css.fontSize);
    const smaller = Math.max(Math.floor(size * (room / wide) * 100) / 100, SMALLEST_TITLE);
    if (smaller >= size) return;
    el.style.fontSize = `${smaller}px`;
  }
}

// --- pages ---------------------------------------------------------------------

interface Page {
  el: HTMLElement;
  kind: PageKind;
  /** The headings on it, and the places for the page numbers of others. */
  headings: string[];
  slots: HTMLElement[];
  figures: number;
  furniture: Node[];
  /** What the furniture was drawn for. */
  drawn: string;
  /** What was decided on it, for the trace. */
  decisions: Decision[];
}

/**
 * Pages that depend on nothing but the blocks they were made of: from one that
 * starts with a whole block up to the next that does.
 */
interface Run {
  /** Those blocks, with the ones that were tried and had to move on. */
  blocks: string[];
  /** How many of them are on the pages. */
  taken: number;
  /** Whether the text ended here. */
  last: boolean;
  /** How many figures come before it: their numbers are part of the text. */
  figures: number;
  pages: Page[];
}

interface Block {
  /** Two blocks with the same markup look the same. */
  html: string;
  el: HTMLElement | null;
  /** A copy that is ready to be laid out. */
  copy?: HTMLElement;
}

function promoteIds(el: HTMLElement) {
  if (el.hasAttribute("data-hid")) {
    el.id = el.getAttribute("data-hid")!;
    el.removeAttribute("data-hid");
  }
  for (const h of Array.from(el.querySelectorAll<HTMLElement>("[data-hid]"))) {
    h.id = h.getAttribute("data-hid")!;
    h.removeAttribute("data-hid");
  }
}

async function waitForImages(imgs: HTMLImageElement[]) {
  await Promise.all(
    imgs.map((img) =>
      img.complete
        ? img.decode?.().catch(() => undefined)
        : new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }),
    ),
  );
}

export async function waitForFonts(families: string[]) {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all(families.map((f) => document.fonts.load(f).catch(() => undefined)));
  await document.fonts.ready;
}

function makeStaging(root: HTMLElement): HTMLElement {
  const doc = root.ownerDocument;
  const staging = doc.createElement("div");
  for (const a of Array.from(root.attributes)) if (a.name !== "id") staging.setAttribute(a.name, a.value);
  staging.classList.add("sk-staging");
  staging.setAttribute("aria-hidden", "true");
  // Of a size of its own: what happens in it moves nothing else.
  Object.assign(staging.style, { position: "absolute", left: "-20000px", top: "0", width: "var(--d-page-w)", height: "var(--d-page-h)", contain: "layout size", pointerEvents: "none", transform: "none", zoom: "1" });
  doc.body.append(staging);
  return staging;
}

type Flow = Extract<DocumentPart, { type: "flow" }>;

function newBox(staging: HTMLElement, { kind, className, style, trace }: Flow) {
  const doc = staging.ownerDocument;
  const page = doc.createElement("div");
  page.className = "sk-page";
  page.dataset.kind = kind;
  const body = doc.createElement("div");
  body.className = "sk-page-body";
  const flow = doc.createElement("div");
  flow.className = ["sk-prose", kind === "toc" && "sk-toc", className].filter(Boolean).join(" ");
  if (style) flow.setAttribute("style", style);
  if (trace) Object.assign(flow.dataset, trace);
  body.append(flow);
  page.append(body);
  staging.append(page);
  const { bottom, height } = body.getBoundingClientRect();
  return { page, flow, bottom, height };
}

// --- chrome --------------------------------------------------------------------

/** What goes round the text of a page: behind it, and after it. */
function furnitureFor(doc: Document, ctx: RenderContext, info: PageInfo, own: PaginateInput["furniture"]): [behind: Node[], after: Node[]] {
  const behind = own?.("background", info) ?? [];
  const wm = watermarkText(ctx);
  if (wm) {
    const w = doc.createElement("div");
    w.className = "sk-watermark";
    w.setAttribute("aria-hidden", "true");
    const s = doc.createElement("span");
    s.textContent = wm;
    w.append(s);
    behind.push(w);
  }
  if (info.kind === "cover" || (info.kind === "toc" && !ctx.tokens.numbering.chromeOnToc)) return [behind, []];
  const after = (["header", "footer"] as const).flatMap((part) => own?.(part, info) ?? chromeBar(doc, ctx, info, part) ?? []);
  return [behind, after];
}

// --- entry ------------------------------------------------------------------------

/** How long the browser is kept busy at a time, in milliseconds. */
const STEP = 10;
/** How long somebody waits before the pages that are ready are shown. */
const PATIENCE = 100;
const DROPPED = Symbol("dropped");
const FIGURES = ".sk-prose .sk-figure figcaption:not(:empty):not([data-empty])";

/** Null when it was dropped on the way. */
export async function paginate(input: PaginateInput): Promise<PaginateResult | null> {
  const { ctx, live } = input;
  const doc = input.root.ownerDocument;
  const kept = live?.kept;
  const styles = Array.from(input.root.querySelectorAll(":scope > style"), (s) => s.textContent).join("\n");
  // Counters of a theme's own run through the whole report, so then every page stays.
  const counters = /counter-(reset|increment|set)/.test(styles);
  const figuresCount = input.root.dataset.captionNumbering === "true";
  if (kept) {
    const look = [ctx.tokens.page.h1NewPage, ...Array.from(input.root.attributes, (a) => `${a.name}=${a.value}`), styles].join("\n");
    if (kept.look !== look || counters) kept.runs.clear();
    kept.look = look;
    const drawnFor = [ctx, input.furniture && live.doc];
    if (drawnFor.some((x, i) => x !== kept.drawnFor[i])) kept.drawing++;
    kept.drawnFor = drawnFor;
  }

  const staging = makeStaging(input.root);
  const all: Page[] = [];
  /** What began with a page, for the trace. */
  const begins = new Map<Page, PageKind>();
  const runs = new Map<string, Run[]>();
  const used = new Set<Run>();
  let figures = 0;
  let numbered = 0;

  let until = performance.now() + STEP;
  let shown = kept?.total ? performance.now() : -Infinity;
  const show = (every = false) => {
    if (!live || (!every && (counters || performance.now() - shown < PATIENCE))) return;
    live.show(all.map((p) => p.el), every);
    shown = performance.now();
  };
  const rest = async () => {
    if (!input.dropped || performance.now() < until) return;
    if (all.length) show();
    await breathe();
    if (input.dropped()) throw DROPPED;
    until = performance.now() + STEP;
  };

  // Covers carry no number, and don't count unless the theme says so.
  const counted = (kind: PageKind) => kind !== "cover" || ctx.tokens.numbering.countCover;
  const draw = (p: Page, info: PageInfo) => {
    const drawn = `${kept?.drawing} ${info.index} ${info.number} ${info.total}`;
    if (p.drawn === drawn) return;
    p.drawn = drawn;
    const [behind, after] = furnitureFor(doc, ctx, info, input.furniture);
    const nodes = [...behind, ...after];
    if (ctx.trace) nodes.forEach((n, i) => numberParts(n as Element, `page@${info.index + 1}.${i}`, `page@${info.index + 1}.${i}`));
    if (nodes.length !== p.furniture.length || nodes.some((n, i) => !n.isEqualNode(p.furniture[i]!))) {
      for (const n of p.furniture) (n as ChildNode).remove();
      p.el.prepend(...behind);
      p.el.append(...after);
      p.furniture = nodes;
    }
    p.el.dataset.page = String(info.index + 1);
  };
  const add = (p: Page) => {
    figures += p.figures;
    const number = counted(p.kind) ? ++numbered : null;
    all.push(p);
    if (live && !p.drawn) draw(p, { index: all.length - 1, kind: p.kind, number, total: kept!.total });
  };

  const asPage = (el: HTMLElement, kind: PageKind, decisions: Decision[] = []): Page => {
    const p: Page = {
      el,
      kind,
      headings: kind === "body" || kind === "page" ? Array.from(el.querySelectorAll("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]"), (h) => h.id) : [],
      slots: Array.from(el.querySelectorAll<HTMLElement>("[data-for]")),
      figures: figuresCount ? el.querySelectorAll(FIGURES).length : 0,
      furniture: [],
      drawn: "",
      decisions,
    };
    if (live) {
      // A page that isn't drawn while it is out of sight counts for itself. One
      // with a drawing's parts is always drawn: the same ones elsewhere take them from it.
      if (p.figures && figures) (el.querySelector<HTMLElement>(".sk-page-body") ?? el).style.counterReset = `sk-figure ${figures}`;
      if ((kind === "body" || kind === "toc") && !counters && !el.querySelector("svg [id]")) el.dataset.far = "";
    }
    return p;
  };
  /** Pages with a picture that couldn't be fetched are made again, with another try. */
  const keep = (key: string, run: Run) => {
    if (!kept || counters || run.pages.some((p) => Array.from(p.el.querySelectorAll("img")).some((i) => !i.naturalWidth))) return;
    for (const m of [runs, kept.runs]) m.set(key, [...(m.get(key) ?? []), run]);
    used.add(run);
  };

  /** A block as it is now, with the document's own in the places kept for them. */
  const read = async (el: HTMLElement): Promise<Block> => {
    const place = async (at: Element) => (await input.block?.(Number(at.getAttribute(BLOCK_PLACE)))) ?? null;
    let real: HTMLElement | null = el;
    if (el.hasAttribute(BLOCK_PLACE)) real = await place(el);
    else if (el.querySelector(`[${BLOCK_PLACE}]`)) {
      real = el.cloneNode(true) as HTMLElement;
      for (const at of Array.from(real.querySelectorAll(`[${BLOCK_PLACE}]`))) {
        const block = await place(at);
        if (block) at.replaceWith(block.cloneNode(true));
        else at.remove();
      }
    }
    await rest();
    return { el: real, html: live ? (real?.outerHTML ?? "") : "" };
  };
  const pool = doc.createElement("div");
  pool.className = "sk-prose";
  pool.style.width = "var(--d-content-w)";
  /** Copies, laid out once at content width so images load and decode before measuring. */
  const prepare = async (blocks: Block[], kind: PageKind, from = 0) => {
    for (const [i, b] of blocks.entries()) {
      if (!b.el || b.copy) continue;
      b.copy = b.el.cloneNode(true) as HTMLElement;
      promoteIds(b.copy);
      if (ctx.trace) numberParts(b.copy, `${kind}.${from + i}`);
    }
    const imgs = blocks.flatMap((b) => (b.copy ? [...(b.copy.tagName === "IMG" ? [b.copy as HTMLImageElement] : []), ...Array.from(b.copy.querySelectorAll("img"))] : []));
    if (!imgs.length) return;
    pool.append(...blocks.flatMap((b) => b.copy ?? []));
    staging.append(pool);
    await waitForImages(imgs);
    pool.replaceChildren();
    pool.remove();
    if (input.dropped?.()) throw DROPPED;
  };

  const sheet = async (kind: "cover" | "page", block: Block) => {
    const key = `${kind} ${block.html}`;
    const known = kept?.runs.get(key)?.find((r) => !used.has(r) && (r.figures === figures || !r.pages[0]!.figures));
    if (known) {
      used.add(known);
      runs.set(key, [...(runs.get(key) ?? []), known]);
      return add(known.pages[0]!);
    }
    await prepare([block], kind);
    block.copy!.dataset.kind = kind;
    const decisions: Decision[] = [];
    // The first page only: a theme's back page has no number either.
    const title = kind === "cover" && !all.length ? block.copy!.querySelector<HTMLElement>('h1, [role="heading"][aria-level="1"]') : null;
    if (title) {
      staging.append(block.copy!);
      const size = () => (ctx.trace ? px(getComputedStyle(title).fontSize) : 0);
      const from = size();
      await fitTitle(title);
      const to = size();
      if (to !== from) decisions.push({ did: "title", id: idOf(title), from, to });
      block.copy!.remove();
      if (input.dropped?.()) throw DROPPED;
    }
    const run: Run = { blocks: [block.html], taken: 1, last: false, figures, pages: [asPage(block.copy!, kind, decisions)] };
    keep(key, run);
    add(run.pages[0]!);
  };

  const flow = async (part: Flow, ready: Block[]) => {
    const count = part.blocks.length;
    const block = async (i: number) => (ready[i] ??= await read(part.blocks[i]!));
    const h1NewPage = part.kind === "body" && ctx.tokens.page.h1NewPage;
    const keyOf = (first: Block) => [part.kind, part.className, part.style, part.trace?.trace, first.html].join(" ");

    const known = async (at: number): Promise<Run | undefined> => {
      next: for (const run of kept?.runs.get(keyOf(ready[at]!)) ?? []) {
        const end = at + run.blocks.length;
        if (used.has(run) || (run.last ? end !== count : end > count)) continue;
        if (run.figures !== figures && run.pages.some((p) => p.figures)) continue;
        for (let i = 1; i < run.blocks.length; i++) if ((await block(at + i)).html !== run.blocks[i]) continue next;
        used.add(run);
        return run;
      }
    };

    const lay = async (start: number): Promise<Run> => {
      const run: Run = { blocks: [], taken: 0, last: false, figures, pages: [] };
      type Item = { el: HTMLElement; /** Its place in the text, for a block that is still whole. */ at: number | null };
      const queue: Item[] = [];
      let placed: Item[] = [];
      let next = start;
      let box = newBox(staging, part);
      let decisions: Decision[] = [];
      const tell = ctx.trace ? (d: Decision) => void decisions.push(d) : undefined;
      const pull = async (): Promise<Item | null> => {
        while (next < count) {
          const b = await block(next++);
          run.blocks.push(b.html);
          if (!b.el) continue;
          await prepare([b], part.kind, next - 1);
          return { el: b.copy!, at: next - 1 };
        }
        return null;
      };
      /** Turns the page. True when the new one starts with a whole block: what comes there has nothing to do with this. */
      const turn = (): boolean => {
        const page = asPage(box.page, part.kind, decisions);
        decisions = [];
        if (!counters) {
          box.page.remove();
          // The numbers of the figures go on.
          if (page.figures) staging.style.counterReset = `sk-figure ${figures + page.figures} sk-table`;
        }
        run.pages.push(page);
        add(page);
        if (queue.some((i) => i.at === null)) {
          box = newBox(staging, part);
          placed = [];
          return false;
        }
        run.taken = (queue[0]?.at ?? next) - start;
        return true;
      };

      for (;;) {
        const item = queue.shift() ?? (await pull());
        if (!item) {
          run.taken = count - start;
          run.last = true;
          if (placed.length) turn();
          else box.page.remove();
          return run;
        }
        const { el } = item;
        const breaks = el.hasAttribute("data-page-break");
        if (placed.length && (breaks || (h1NewPage && el.tagName === "H1" && el.dataset.split !== "tail"))) {
          tell?.({ did: breaks ? "break" : "h1", id: idOf(el) });
          if (!breaks) queue.unshift(item);
          if (turn()) return run;
          continue;
        }
        if (breaks) continue;
        box.flow.append(el);
        placed.push(item);
        const fits = bottomOf(el) <= box.bottom + EPS;
        if (!fits) {
          let fate: Moved | undefined;
          const tail = splitElement(el, box.bottom, tell && ((m) => (fate = m)));
          if (tail) queue.unshift({ el: tail, at: null });
          else if (placed.length === 1) forceFit(el, box, tell);
          else {
            // Headings go along with what follows them.
            do queue.unshift(placed.pop()!);
            while (placed.length > 1 && isHeading(placed.at(-1)!.el));
            if (fate?.did === "move") fate.along = queue.slice(0, queue.findIndex((i) => i.el === el)).map((i) => idOf(i.el));
            for (const i of queue) i.el.remove();
          }
          if (fate && (tail || placed[0] !== item)) tell!(fate);
          if (turn()) return run;
        }
        await rest();
      }
    };

    for (let at = 0; at < count; ) {
      const first = await block(at);
      if (!first.el || first.el.hasAttribute("data-page-break")) {
        at++;
        continue;
      }
      const key = keyOf(first);
      let run = await known(at);
      if (run) {
        runs.set(key, [...(runs.get(key) ?? []), run]);
        run.pages.forEach(add);
      } else {
        run = await lay(at);
        keep(key, run);
      }
      at += run.taken;
    }
  };

  try {
    const parts = input.parts.map((part) => ({ part, ready: [] as Block[] }));
    if (!live) {
      for (const { part, ready } of parts) for (const el of part.type === "sheet" ? [part.el] : part.blocks) ready.push(await read(el));
      for (const { part, ready } of parts) await prepare(ready, part.kind);
    }
    for (const { part, ready } of parts) {
      const before = all.length;
      if (part.type === "sheet") await sheet(part.kind, ready[0] ?? (await read(part.el)));
      else await flow(part, ready);
      if (ctx.trace && all[before]) begins.set(all[before], part.kind);
      await rest();
    }

    const total = numbered;
    if (kept) Object.assign(kept, { runs, total });
    let last = 0;
    const infos = all.map((p, index): PageInfo => ({ index, kind: p.kind, number: counted(p.kind) ? ++last : null, total }));
    const headingPages: Record<string, number> = {};
    all.forEach((p, i) => {
      const { number } = infos[i]!;
      if (number !== null) for (const id of p.headings) if (!(id in headingPages)) headingPages[id] = number;
    });
    // The new pages first, so that what somebody wrote is there at once.
    for (const [i, p] of all.entries()) {
      if (p.el.isConnected && !staging.contains(p.el)) continue;
      draw(p, infos[i]!);
      await rest();
    }
    for (const p of all) {
      for (const slot of p.slots) {
        const n = String(headingPages[slot.dataset.for!] ?? "");
        if (slot.textContent !== n) slot.textContent = n;
      }
    }
    show(true);
    for (const [i, p] of all.entries()) {
      draw(p, infos[i]!);
      await rest();
    }
    for (const p of all) if (staging.contains(p.el)) p.el.remove();
    return { pages: all.map((p) => p.el), headingPages, ...(ctx.trace && { trace: all.map((p): PageTrace => ({ begins: begins.get(p), decisions: p.decisions })) }) };
  } catch (err) {
    if (err === DROPPED) return null;
    throw err;
  } finally {
    staging.remove();
  }
}
