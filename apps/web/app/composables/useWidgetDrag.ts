import type { Column, WidgetId } from "@flawtrail/core";

/** How far the pointer moves before it is a drag and not a press. */
const SLACK = 4;
/** Near the top and bottom of the page, it scrolls along. */
const EDGE = 72;

/**
 * Moving a widget of the home page with a mouse, a finger or a pen. Nothing on
 * the page changes until it is let go: a line shows where it would land, so
 * the widgets don't jump about under the pointer.
 */
export function useWidgetDrag(board: () => HTMLElement | null, drop: (id: WidgetId, column: Column, at: number) => void) {
  const drag = ref<{ id: WidgetId; x: number; y: number; line: Record<"left" | "top" | "width" | "height", string> } | null>(null);

  /** The place nearest to the pointer, and the line that marks it. */
  function aim(id: WidgetId, x: number, y: number) {
    const columns = [...board()!.querySelectorAll<HTMLElement>("[data-column]")].map((el) => ({ el, box: el.getBoundingClientRect() }));
    const [main, side] = columns as [(typeof columns)[number], (typeof columns)[number]];
    const { el, box } = (main.box.right <= side.box.left ? x > (main.box.right + side.box.left) / 2 : y > (main.box.bottom + side.box.top) / 2) ? side : main;
    const tiles = [...el.querySelectorAll<HTMLElement>("[data-widget]")].filter((t) => t.dataset.widget !== id).map((t) => t.getBoundingClientRect());
    const isHalf = (t: DOMRect) => t.width < box.width * 0.75;
    const after = tiles.findIndex((t) => y < t.top || (y <= t.bottom && (isHalf(t) ? x < t.left + t.width / 2 : y < t.top + t.height / 2)));
    const at = after < 0 ? tiles.length : after;
    const beside = tiles[at] ?? tiles.at(-1);
    const px = (left: number, top: number, width: number, height: number) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    const line = !beside
      ? px(box.left, box.top, box.width, 4)
      : isHalf(beside)
        ? px(tiles[at] ? beside.left - 13 : beside.right + 9, beside.top, 4, beside.height)
        : px(beside.left, tiles[at] ? beside.top - 13 : beside.bottom + 9, beside.width, 4);
    return { column: el.dataset.column as Column, at, line };
  }

  function grab(start: PointerEvent, id: WidgetId) {
    if (start.button !== 0) return;
    const handle = start.currentTarget as HTMLElement;
    const page = handle.closest<HTMLElement>(".sk-app-page");
    let [x, y] = [start.clientX, start.clientY];
    let place: ReturnType<typeof aim> | null = null;
    const over = new AbortController();
    handle.setPointerCapture(start.pointerId);

    const look = () => {
      place = aim(id, x, y);
      drag.value = { id, x, y, line: place.line };
    };
    const scroll = () => {
      if (over.signal.aborted) return;
      const { top, bottom } = page!.getBoundingClientRect();
      const by = y < top + EDGE ? y - top - EDGE : y > bottom - EDGE ? y - bottom + EDGE : 0;
      if (by) {
        page!.scrollBy(0, Math.max(-EDGE, Math.min(EDGE, by)) / 5);
        look();
      }
      requestAnimationFrame(scroll);
    };
    const end = (let_go: boolean) => {
      over.abort();
      drag.value = null;
      if (let_go && place) drop(id, place.column, place.at);
    };
    const on = { signal: over.signal };
    handle.addEventListener("pointermove", (e) => {
      [x, y] = [e.clientX, e.clientY];
      if (!place && Math.hypot(x - start.clientX, y - start.clientY) < SLACK) return;
      if (!place && page) requestAnimationFrame(scroll);
      look();
    }, on);
    handle.addEventListener("pointerup", () => end(true), on);
    handle.addEventListener("pointercancel", () => end(false), on);
    window.addEventListener("keydown", (e) => e.key === "Escape" && end(false), on);
  }

  return { drag, grab };
}
