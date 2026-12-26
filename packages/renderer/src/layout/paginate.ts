import type { RenderContext } from "../context";
import { chromeBar } from "./chrome";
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

/** "page" is a fixed page a theme places between the others, such as a contact page. */
export type PageKind = "cover" | "toc" | "body" | "page";

export interface PageInfo {
  index: number;
  kind: PageKind;
  /** Displayed page number, null when the page isn't numbered (cover). */
  number: number | null;
  /** Count of numbered pages, for {pages}. */
  total: number;
}

export interface PaginateInput {
  ctx: RenderContext;
  /** The themed root (.sk-doc) — staging copies its variables. */
  root: HTMLElement;
  parts: DocumentPart[];
  /** Theme templates for page furniture; undefined where the built-in one applies. */
  furniture?: (name: "header" | "footer" | "background", info: PageInfo) => Node[] | undefined;
}

/**
 * The document in order: whole pages (a cover) and runs of blocks laid out
 * over as many pages as they need.
 */
export type DocumentPart =
  | { type: "sheet"; kind: "cover" | "page"; el: HTMLElement }
  | { type: "flow"; kind: "toc" | "body"; blocks: HTMLElement[]; className?: string; style?: string };

/** Read the parts from a rendered source: `data-sheet` and `data-flow-src` mark them. */
export function documentParts(source: HTMLElement): DocumentPart[] {
  return (Array.from(source.children) as HTMLElement[]).flatMap((el): DocumentPart[] => {
    if (el.dataset.sheet) return [{ type: "sheet", kind: el.dataset.sheet === "cover" ? "cover" : "page", el }];
    if (!el.dataset.flowSrc) return [];
    const className = Array.from(el.classList).filter((c) => c !== "sk-prose").join(" ");
    return [{ type: "flow", kind: el.dataset.flowSrc === "toc" ? "toc" : "body", blocks: Array.from(el.children) as HTMLElement[], className, style: el.getAttribute("style") ?? "" }];
  });
}

export interface PaginateResult {
  pages: HTMLElement[];
  /** Heading id → displayed page number. */
  headingPages: Record<string, number>;
}

const BLOCK_TAGS = new Set(["P", "UL", "OL", "LI", "DIV", "FIGURE", "TABLE", "PRE", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "ASIDE", "DL", "SECTION"]);
const EPS = 0.75;

/** Headings and labels: never split, never left alone at the bottom of a page. */
function isHeading(el: Element): boolean {
  return /^H[1-6]$/.test(el.tagName) || el.classList.contains("sk-toc-title") || el.hasAttribute("data-keep");
}

function isAtomic(el: Element): boolean {
  return (
    isHeading(el) ||
    el.tagName === "FIGURE" ||
    el.tagName === "HR" ||
    el.tagName === "IMG" ||
    (el.classList.contains("sk-cmp") && !el.hasAttribute("data-flow")) ||
    el.classList.contains("sk-toc-entry") ||
    el.hasAttribute("data-atom")
  );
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

function splitText(el: HTMLElement, limit: number, boundary: RegExp): HTMLElement | null {
  const ix = indexText(el);
  if (!ix.length) return null;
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
  if (pos >= ix.length) return null;
  // Back up to a break opportunity so no word is cut.
  while (pos > 0 && !boundary.test(charAt(ix, pos - 1))) pos--;
  if (pos <= 0) return null;
  const { node, offset } = locate(ix, pos);
  range.setStart(node, offset);
  range.setEnd(el, el.childNodes.length);
  const frag = range.extractContents();
  const tail = el.cloneNode(false) as HTMLElement;
  tail.append(frag);
  trimStart(tail, el.tagName === "PRE");
  markSplit(el, tail);
  return tail;
}

/** Drops the whitespace left at the cut; in code only the line break, so indentation survives. */
function trimStart(el: HTMLElement, keepIndent = false) {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode() as Text | null;
  if (first) first.data = first.data.replace(keepIndent ? /^\n+/ : /^[ \t\n]+/, "");
}

// --- containers ----------------------------------------------------------------

function splitChildren(el: HTMLElement, limit: number): HTMLElement | null {
  const kids = Array.from(el.children) as HTMLElement[];
  const lim = innerLimit(el, limit);
  const idx = kids.findIndex((k) => bottomOf(k) > lim + EPS);
  if (idx < 0) return null;
  const childTail = splitElement(kids[idx]!, lim);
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
    if (moveFrom === 0) return null;
  }
  for (const k of kids.slice(moveFrom)) tail.append(k);
  if (el.tagName === "OL") {
    const start = Number((el as HTMLOListElement).getAttribute("start") ?? 1);
    const kept = el.children.length - (childTail ? 1 : 0);
    tail.setAttribute("start", String(start + kept));
  }
  markSplit(el, tail);
  return tail;
}

/** A row too tall for any page, cut between the blocks in its cells (a long list of affected hosts). */
function splitRow(row: HTMLTableRowElement, limit: number): HTMLTableRowElement | null {
  const tail = row.cloneNode(false) as HTMLTableRowElement;
  let cut = false;
  for (const cell of Array.from(row.cells)) {
    const lim = innerLimit(cell, limit);
    const blocks = Array.from(cell.children) as HTMLElement[];
    const from = blocks.findIndex((b) => bottomOf(b) > lim + EPS);
    // The row's label is repeated; a cell that fits leaves an empty one behind.
    const rest = cell.cloneNode(from < 0 && cell.tagName === "TH") as HTMLElement;
    if (from === 0) return null;
    if (from > 0) {
      rest.append(...blocks.slice(from));
      cut = true;
    }
    tail.append(rest);
  }
  return cut ? tail : null;
}

function splitTable(wrap: HTMLElement, limit: number): HTMLElement | null {
  const table = wrap.querySelector("table");
  const tbody = table?.tBodies[0];
  if (!table || !tbody) return null;
  const rows = Array.from(tbody.rows);
  const lim = innerLimit(wrap, limit);
  let idx = rows.findIndex((r) => bottomOf(r) > lim + EPS);
  if (idx < 0) return null;
  const pageHeight = wrap.closest(".sk-page-body")?.getBoundingClientRect().height ?? Infinity;
  // A finding's facts read as one block, unless that would leave half a page empty.
  if (wrap.classList.contains("sk-c-finding-meta") && wrap.getBoundingClientRect().height < pageHeight / 2) return null;
  const rowTail = rows[idx]!.getBoundingClientRect().height > pageHeight / 2 ? splitRow(rows[idx]!, lim) : null;
  if (!rowTail) {
    // Never leave a lone row behind (or carry a header with no rows), nor send one ahead.
    if (idx === 0 || (idx === 1 && rows.length > 3)) return null;
    if (idx === rows.length - 1 && idx > 2) idx--;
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
  return tailWrap;
}

/** Keep the part of el that fits above `limit`; return the rest, or null when nothing fits. */
function splitElement(el: HTMLElement, limit: number): HTMLElement | null {
  const rect = el.getBoundingClientRect();
  if (rect.top >= limit - 4) return null;
  if (isAtomic(el)) return null;
  if (el.tagName === "PRE") return splitText(el, innerLimit(el, limit), /\n/);
  if (el.classList.contains("sk-table-wrap") || el.classList.contains("tableWrapper")) return splitTable(el, limit);
  if (el.tagName === "TABLE") return null;
  if (el.tagName === "P" || !hasBlockChildren(el)) return splitText(el, limit, /[\s­‐-—/]/);
  return splitChildren(el, limit);
}

/** An unsplittable block taller than a whole page: scale it down. */
function forceFit(el: HTMLElement, available: number) {
  const h = el.getBoundingClientRect().height;
  if (h <= available + EPS) return;
  if (el.tagName === "FIGURE") {
    const img = el.querySelector("img");
    const cap = el.querySelector("figcaption");
    if (img) {
      const capH = cap ? cap.getBoundingClientRect().height + 10 : 0;
      img.style.maxHeight = `${Math.max(available - capH - 2, 40)}px`;
      img.style.width = "auto";
      img.style.maxWidth = "100%";
      img.style.marginInline = "auto";
      return;
    }
  }
  if (isAtomic(el)) {
    const ratio = Math.max(available / h, 0.25);
    el.style.setProperty("zoom", String(Math.floor(ratio * 1000) / 1000));
  }
}

// --- pages ---------------------------------------------------------------------

interface Box {
  page: HTMLElement;
  body: HTMLElement;
  flow: HTMLElement;
  kind: PageKind;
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

async function waitForImages(scope: HTMLElement) {
  const imgs = Array.from(scope.querySelectorAll("img"));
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
  Object.assign(staging.style, { position: "absolute", left: "-20000px", top: "0", pointerEvents: "none", transform: "none", zoom: "1" });
  doc.body.append(staging);
  return staging;
}

function newBox(staging: HTMLElement, kind: PageKind, look: Pick<Extract<DocumentPart, { type: "flow" }>, "className" | "style">): Box {
  const doc = staging.ownerDocument;
  const page = doc.createElement("div");
  page.className = "sk-page";
  page.dataset.kind = kind;
  const body = doc.createElement("div");
  body.className = "sk-page-body";
  const flow = doc.createElement("div");
  flow.className = ["sk-prose", kind === "toc" && "sk-toc", look.className].filter(Boolean).join(" ");
  if (look.style) flow.setAttribute("style", look.style);
  body.append(flow);
  page.append(body);
  staging.append(page);
  return { page, body, flow, kind };
}

function flowPages(staging: HTMLElement, blocks: HTMLElement[], kind: PageKind, h1NewPage: boolean, look: Parameters<typeof newBox>[2]): HTMLElement[] {
  const boxes: Box[] = [];
  let cur = newBox(staging, kind, look);
  boxes.push(cur);
  const fresh = () => {
    if (!cur.flow.childElementCount) return;
    cur = newBox(staging, kind, look);
    boxes.push(cur);
  };
  const queue = [...blocks];
  let guard = 0;
  while (queue.length && guard++ < 50000) {
    const el = queue.shift()!;
    if (el.hasAttribute("data-page-break")) {
      fresh();
      continue;
    }
    if (h1NewPage && el.tagName === "H1" && el.dataset.split !== "tail") fresh();
    cur.flow.append(el);
    const bodyRect = cur.body.getBoundingClientRect();
    const limit = bodyRect.bottom;
    if (bottomOf(el) <= limit + EPS) continue;

    const alone = cur.flow.childElementCount === 1;
    const tail = splitElement(el, limit);
    if (tail) {
      fresh();
      queue.unshift(tail);
      continue;
    }
    if (alone) {
      forceFit(el, bodyRect.height);
      fresh();
      continue;
    }
    el.remove();
    const carry: HTMLElement[] = [];
    let last = cur.flow.lastElementChild as HTMLElement | null;
    while (last && isHeading(last) && cur.flow.childElementCount > 1) {
      carry.unshift(last);
      last.remove();
      last = cur.flow.lastElementChild as HTMLElement | null;
    }
    fresh();
    queue.unshift(...carry, el);
  }
  const pages = boxes.filter((b) => b.flow.childElementCount).map((b) => b.page);
  for (const b of boxes) if (!b.flow.childElementCount) b.page.remove();
  return pages;
}

// --- chrome --------------------------------------------------------------------

function decorate(page: HTMLElement, ctx: RenderContext, info: PageInfo, furniture: PaginateInput["furniture"]) {
  const doc = page.ownerDocument;
  const wm = watermarkText(ctx);
  if (wm) {
    const w = doc.createElement("div");
    w.className = "sk-watermark";
    w.setAttribute("aria-hidden", "true");
    const s = doc.createElement("span");
    s.textContent = wm;
    w.append(s);
    page.prepend(w);
  }
  const background = furniture?.("background", info);
  if (background) page.prepend(...background);
  if (info.kind === "cover") return;
  if (info.kind === "toc" && !ctx.tokens.numbering.chromeOnToc) return;
  for (const part of ["header", "footer"] as const) {
    const own = furniture?.(part, info);
    const bar = own ? null : chromeBar(doc, ctx, info, part);
    page.append(...(own ?? (bar ? [bar] : [])));
  }
}

// --- entry ------------------------------------------------------------------------

export async function paginate(input: PaginateInput): Promise<PaginateResult> {
  const { ctx } = input;
  const staging = makeStaging(input.root);
  try {
    const clone = (els: HTMLElement[]) =>
      els.map((e) => {
        const c = e.cloneNode(true) as HTMLElement;
        promoteIds(c);
        return c;
      });
    const parts = input.parts.map((p): DocumentPart => (p.type === "sheet" ? { ...p, el: p.el.cloneNode(true) as HTMLElement } : { ...p, blocks: clone(p.blocks) }));

    // Lay everything out once at content width so images load and decode
    // before measuring.
    const pool = staging.ownerDocument.createElement("div");
    pool.className = "sk-prose";
    pool.style.width = "var(--d-content-w)";
    for (const p of parts) pool.append(...(p.type === "sheet" ? [p.el] : p.blocks));
    staging.append(pool);
    await waitForImages(pool);
    pool.remove();

    const all = parts.flatMap((p): { el: HTMLElement; kind: PageKind }[] => {
      if (p.type === "flow") return p.blocks.length ? flowPages(staging, p.blocks, p.kind, p.kind === "body" && ctx.tokens.page.h1NewPage, p).map((el) => ({ el, kind: p.kind })) : [];
      p.el.dataset.kind = p.kind;
      return [{ el: p.el, kind: p.kind }];
    });
    // Covers carry no number, and don't count unless the theme says so.
    const countCover = ctx.tokens.numbering.countCover;
    const counted = (kind: PageKind) => kind !== "cover" || countCover;
    const total = all.filter((p) => counted(p.kind)).length;
    let last = 0;
    const headingPages: Record<string, number> = {};
    all.forEach((p, index) => {
      const number = counted(p.kind) ? ++last : null;
      decorate(p.el, ctx, { index, kind: p.kind, number, total }, input.furniture);
      p.el.dataset.page = String(index + 1);
      if ((p.kind === "body" || p.kind === "page") && number !== null) {
        for (const h of Array.from(p.el.querySelectorAll<HTMLElement>("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]"))) {
          if (!(h.id in headingPages)) headingPages[h.id] = number;
        }
      }
    });
    for (const p of all) {
      for (const slot of Array.from(p.el.querySelectorAll<HTMLElement>("[data-for]"))) {
        const n = headingPages[slot.dataset.for!];
        slot.textContent = n === undefined ? "" : String(n);
      }
    }
    const pages = all.map((p) => p.el);
    for (const p of pages) p.remove();
    return { pages, headingPages };
  } finally {
    staging.remove();
  }
}
