import type { Layout, Sides } from "../../src/inspection";

// Everything is measured on paper, in the size it is printed in. A browser rounds lines and
// letters to the points of the screen, so a page that is shown small isn't exactly a small page.

const px = (v: string): number => Number.parseFloat(v) || 0;

/** VS Code has the older kind of zoom switched on: there an element measures itself in its own pixels, and doesn't say how large those are. */
const OLD_ZOOM = !("currentCSSZoom" in Element.prototype);
export function zoomOf(el: Element): number {
  if (!OLD_ZOOM) return el.currentCSSZoom;
  let zoom = 1;
  for (let at: Element | null = el; at; at = at.parentElement) zoom *= px(getComputedStyle(at).zoom) || 1;
  return zoom;
}
/** Where an element is in the window. */
export function rectOf(el: Element): Box {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  const by = OLD_ZOOM ? zoomOf(el) : 1;
  return { left: left * by, top: top * by, right: right * by, bottom: bottom * by };
}

/** The nearest box around an element that scrolls. */
function scrollerOf(el: Element): Element | null {
  let at = el.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at;
}

/** Does something while a page has its real size. Nobody sees it: it is over before anything is drawn. */
export function onPaper<T>(page: HTMLElement, work: () => T): T {
  if (zoomOf(page) === 1) return work();
  const style = page.getAttribute("style");
  const scroller = scrollerOf(page);
  const [left, top] = [scroller?.scrollLeft ?? 0, scroller?.scrollTop ?? 0];
  page.style.zoom = String(1 / zoomOf(page.parentElement!));
  try {
    return work();
  } finally {
    page.setAttribute("style", style ?? "");
    if (style === null) page.removeAttribute("style");
    // Of a smaller page there is less to scroll.
    if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
    if (scroller && scroller.scrollLeft !== left) scroller.scrollLeft = left;
  }
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Around an element, or around what is in it when it has no box itself. */
export function boxOf(el: Element): Box {
  if (getComputedStyle(el).display !== "contents") return rectOf(el);
  const inner = Array.from(el.children, boxOf).filter((b) => b.right > b.left || b.bottom > b.top);
  if (!inner.length) return rectOf(el);
  const all = (side: keyof Box, of: (...n: number[]) => number) => of(...inner.map((b) => b[side]));
  return { left: all("left", Math.min), top: all("top", Math.min), right: all("right", Math.max), bottom: all("bottom", Math.max) };
}

/** Whether some of an element can be seen in what scrolls it. */
export function isIn(el: Element | null, scroller: Element | null): boolean {
  if (!el?.isConnected || !scroller) return false;
  const [all, it] = [scroller.getBoundingClientRect(), boxOf(el)];
  return it.bottom > all.top + 8 && it.top < all.bottom - 8 && it.right > all.left + 8 && it.left < all.right - 8;
}
/** Scrolls to an element, and moves nothing around the scroller: scrollIntoView() would, also in a window around this page. */
export function bring(el: Element, scroller: Element): void {
  const [all, it] = [scroller.getBoundingClientRect(), boxOf(el)];
  // Its beginning, with room for what the outline says above it.
  scroller.scrollTop += it.top - all.top - Math.max(40, (all.height - (it.bottom - it.top)) / 2);
  if (it.right < all.left || it.left > all.right) scroller.scrollLeft += it.left - all.left - 40;
}

/** The part of a page that its text can fill, for something that stands in it. */
function printable(el: Element, page: HTMLElement): Box | null {
  const body = page.querySelector(":scope > .sk-page-body");
  if (body) return body.contains(el) || page === el ? rectOf(body) : null;
  if (el.closest(".sk-chrome")) return null;
  const { left, top, right, bottom } = rectOf(page);
  const css = getComputedStyle(page);
  return { left: left + px(css.paddingLeft), top: top + px(css.paddingTop), right: right - px(css.paddingRight), bottom: bottom - px(css.paddingBottom) };
}

/** Below the last thing in the text of a page. Null on a page that isn't filled with text. */
export function unusedOn(page: HTMLElement): number | null {
  const body = page.querySelector(":scope > .sk-page-body");
  const flow = /^(?:body|toc)$/.test(page.dataset.kind ?? "") ? body?.firstElementChild : null;
  const last = flow && Array.from(flow.children).findLast((c) => rectOf(c).bottom > rectOf(c).top);
  return last ? Math.max(0, rectOf(body!).bottom - rectOf(last).bottom) : null;
}

/** Null `page`: it is shown by itself. */
export function measure(el: Element, page: HTMLElement | null, paged: boolean): Layout {
  const box = boxOf(el);
  const css = getComputedStyle(el);
  // A block that was too tall for a page has been made smaller, and its CSS doesn't say so.
  const scale = page ? zoomOf(el) / zoomOf(page) : 1;
  const sides = (of: (side: string) => string): Sides => {
    const [top, right, bottom, left] = ["top", "right", "bottom", "left"].map((side) => px(css.getPropertyValue(of(side))) * scale) as [number, number, number, number];
    return { top, right, bottom, left };
  };
  const from = page ? rectOf(page) : box;
  const area = page && paged ? printable(el, page) : null;
  return {
    width: box.right - box.left,
    height: box.bottom - box.top,
    left: box.left - from.left,
    top: box.top - from.top,
    margin: sides((s) => `margin-${s}`),
    border: sides((s) => `border-${s}-width`),
    padding: sides((s) => `padding-${s}`),
    display: css.display.slice(0, 60),
    position: css.position,
    gap: /flex|grid/.test(css.display) && css.gap && css.gap !== "normal" ? css.gap.slice(0, 60) : null,
    below: area && area.bottom - box.bottom,
    area: area && area.bottom - area.top,
    unused: page && paged ? unusedOn(page) : null,
  };
}
