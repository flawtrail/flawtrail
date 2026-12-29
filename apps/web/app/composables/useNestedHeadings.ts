import { useMutationObserver } from "@vueuse/core";

/** The level of each heading in a document that is shown at `from`, whatever levels it has itself and however it jumps between them. */
export function nestedLevels(levels: readonly number[], from: number): number[] {
  const above: number[] = [];
  return levels.map((level) => {
    while (above.length && above.at(-1)! >= level) above.pop();
    above.push(level);
    return Math.min(6, from + above.length - 1);
  });
}

/** A report that is shown in a page has headings of its own. This makes them part of the page's outline, from a level down, instead of beside it. */
export function useNestedHeadings(host: Ref<HTMLElement | null>, from: number) {
  const nest = () => {
    const headings = [...(host.value?.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]") ?? [])].filter((h) => !h.closest("[hidden]"));
    nestedLevels(headings.map((h) => Number(/^H(\d)$/.exec(h.tagName)?.[1] ?? h.getAttribute("aria-level"))), from).forEach((level, i) => headings[i]!.setAttribute("aria-level", String(level)));
  };
  useMutationObserver(host, nest, { childList: true, subtree: true });
  watch(host, nest, { flush: "post" });
}
