import type { Inspector } from "./inspector";

const KEYS = { ArrowUp: "out", ArrowDown: "in", ArrowLeft: "previous", ArrowRight: "next" } as const;

/** What an element with pages in it listens to. As long as nobody inspects, it does nothing. */
export function useSelecting(inspector: Inspector) {
  let waiting = 0;
  return {
    pointermove(e: PointerEvent) {
      if (!inspector.inspecting) return;
      cancelAnimationFrame(waiting);
      waiting = requestAnimationFrame(() => inspector.hover(document.elementFromPoint(e.clientX, e.clientY)));
    },
    pointerleave() {
      cancelAnimationFrame(waiting);
      inspector.hover(null);
    },
    click(e: MouseEvent) {
      if (!inspector.inspecting) return;
      e.preventDefault();
      // Where it was let go: the pages can have been made again since it was pressed.
      inspector.select(document.elementFromPoint(e.clientX, e.clientY));
    },
    keydown(e: KeyboardEvent) {
      if (!inspector.inspecting || e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const to = KEYS[e.key as keyof typeof KEYS] ?? (e.key === "Enter" && !inspector.element ? "in" : undefined);
      if (!to) return;
      e.preventDefault();
      inspector.walk(to);
    },
  };
}
