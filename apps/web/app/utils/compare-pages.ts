// Two versions of the same report, page by page: which pages belong beside each
// other, and which of them look different. It goes by what a page shows (its
// words, where they are, their type and colour, and what is drawn around them),
// so a change in a theme's code that nobody can see doesn't count.

/** One thing on a page: what it is and how it is drawn, and where, in px. */
export interface Drawn {
  look: string;
  at: readonly number[];
}
export interface PageLook {
  /** What the page says, without its header and footer. */
  text: string;
  drawn: Drawn[];
}
export interface PagePair {
  before: number | null;
  after: number | null;
  same: boolean;
}

/** Half a pixel here or there is rounding. */
const CLOSE = 1;
export const sameLook = (a: PageLook, b: PageLook): boolean =>
  a.drawn.length === b.drawn.length && a.drawn.every((x, i) => x.look === b.drawn[i]!.look && x.at.length === b.drawn[i]!.at.length && x.at.every((n, j) => Math.abs(n - b.drawn[i]!.at[j]!) <= CLOSE));

/** Pages that say the same go beside each other, and those between them in their order. */
export function pairPages(before: PageLook[], after: PageLook[]): PagePair[] {
  // The longest run of pages both have, in the order both have them.
  const best = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) best[i]![j] = before[i]!.text === after[j]!.text ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const out: PagePair[] = [];
  const pair = (i: number, j: number) => out.push({ before: i, after: j, same: sameLook(before[i]!, after[j]!) });
  const between = (i: number, iEnd: number, j: number, jEnd: number) => {
    for (; i < iEnd || j < jEnd; i++, j++) {
      if (i < iEnd && j < jEnd) pair(i, j);
      else out.push({ before: i < iEnd ? i : null, after: j < jEnd ? j : null, same: false });
    }
  };
  let [i, j, from, to] = [0, 0, 0, 0];
  while (i < before.length && j < after.length) {
    if (before[i]!.text === after[j]!.text) {
      between(from, i, to, j);
      pair(i, j);
      [from, to] = [++i, ++j];
    } else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  between(from, before.length, to, after.length);
  return out;
}

const TYPE = ["color", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "textTransform", "textDecorationLine", "opacity"] as const;
const BOX = ["backgroundColor", "backgroundImage", "borderTopLeftRadius", "borderBottomRightRadius", "boxShadow", "opacity", "transform", "clipPath"] as const;
const pick = (s: CSSStyleDeclaration, keys: readonly string[]) => keys.map((k) => (s as unknown as Record<string, string>)[k]).join("|");
/** Its lines. A colour of one that isn't there can't be seen. */
const borders = (s: CSSStyleDeclaration) => ["top", "right", "bottom", "left"].map((side) => (parseFloat(s.getPropertyValue(`border-${side}-width`)) > 0 ? ["width", "style", "color"].map((x) => s.getPropertyValue(`border-${side}-${x}`)).join(" ") : "")).join("|");
const isDrawn = (s: CSSStyleDeclaration) => s.backgroundImage !== "none" || !/^rgba\(\d+, \d+, \d+, 0\)$|^transparent$/.test(s.backgroundColor) || s.boxShadow !== "none" || borders(s) !== "|||";
const box = (s: CSSStyleDeclaration) => `${pick(s, BOX)} ${borders(s)}`;

const SHAPE = ["fill", "fillOpacity", "stroke", "strokeWidth", "strokeOpacity", "strokeDasharray", "stopColor", "opacity", "color", "fontFamily", "fontSize", "fontWeight"] as const;
/** Ids are made up for each drawing, so what refers to one isn't a difference. */
const withoutIds = (v: string) => v.replace(/url\([^)]*#[^)]*\)/g, "url").replace(/^#.*/, "");
/** Everything in a drawing: its shapes as they are written, and the colours they end up with. */
const drawing = (svg: Element) =>
  [svg, ...svg.querySelectorAll("*")]
    .map((el) => {
      const written = [...el.attributes].filter((a) => !/^(?:id|class|style|role|aria-.*|data-.*)$/.test(a.name)).map((a) => `${a.name}=${withoutIds(a.value)}`);
      return [el.localName, ...written, withoutIds(pick(getComputedStyle(el), SHAPE)), el.childElementCount ? "" : (el.textContent ?? "").trim()].join(" ");
    })
    .join("\n");

/**
 * Gives the drawings on every page ids of their own. The same page is on the
 * screen twice here, and a gradient would be taken from the first of the two:
 * from the other version, or from a page that is hidden and so has none.
 */
export function ownIds(pages: HTMLElement[], prefix: string): void {
  const first = new Map<string, string>();
  const all = pages.map((page, n) => {
    const own = new Map<string, string>();
    for (const el of page.querySelectorAll("svg [id], svg[id]")) {
      const id = `${prefix}-${n}-${el.id}`;
      own.set(el.id, id);
      if (!first.has(el.id)) first.set(el.id, id);
      el.id = id;
    }
    return own;
  });
  const to = (n: number, id: string) => all[n]!.get(id) ?? first.get(id) ?? id;
  for (const [n, page] of pages.entries()) {
    for (const el of page.querySelectorAll("svg, svg *")) {
      for (const a of [...el.attributes]) {
        const value = /^(?:xlink:)?href$/.test(a.name) && a.value.startsWith("#") ? `#${to(n, a.value.slice(1))}` : a.value.replace(/url\((["']?)#([^)"']+)\1\)/g, (_, q: string, id: string) => `url(${q}#${to(n, id)}${q})`);
        if (value !== a.value) a.value = value;
      }
    }
  }
}

/** What a page on the screen looks like. It has to be visible. */
export function lookOf(page: HTMLElement): PageLook {
  const frame = page.getBoundingClientRect();
  const zoom = frame.width / (parseFloat(getComputedStyle(page).width) || frame.width || 1);
  const at = (r: DOMRect) => [r.left - frame.left, r.top - frame.top, r.width, r.height].map((n) => n / zoom);
  const drawn: Drawn[] = [];
  const text: string[] = [];
  const walk = (el: Element, inBody: boolean) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return;
    const place = at(el.getBoundingClientRect());
    if (el.localName === "svg" || el.localName === "img") {
      drawn.push({ look: el.localName === "img" ? `${(el as HTMLImageElement).currentSrc} ${s.opacity}` : drawing(el), at: place });
      return;
    }
    if (place[2] && place[3] && isDrawn(s)) drawn.push({ look: box(s), at: place });
    for (const part of ["::before", "::after"]) {
      const p = getComputedStyle(el, part);
      if (p.content !== "none" && p.content !== "normal") drawn.push({ look: `${p.content} ${pick(p, TYPE)} ${isDrawn(p) ? box(p) : ""} ${p.width} ${p.height} ${p.top} ${p.left}`, at: place.slice(0, 2) });
    }
    let type = "";
    for (const n of el.childNodes) {
      if (n instanceof Element) walk(n, inBody || n.classList.contains("sk-page-body"));
      else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        const [x, y, w, h] = at(range.getBoundingClientRect()) as [number, number, number, number];
        type ||= pick(s, TYPE);
        const said = n.textContent.trim().replace(/\s+/g, " ");
        // A page number in a header or footer is another one as soon as a page is added.
        const counts = !inBody && /\d/.test(said);
        drawn.push({ look: `${counts ? said.replace(/\d+/g, "0") : said} ${type}`, at: counts ? [y, h] : [x, y, w, h] });
        if (inBody) text.push(said);
      }
    }
  };
  walk(page, false);
  return { text: text.join("\n"), drawn };
}
