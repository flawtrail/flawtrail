import type { PaginateResult } from "@flawtrail/renderer";

// A report on the screen with a few hundred screenshots would fetch all of them before
// somebody has turned the first page. So its pages are laid out with empty pictures of the
// same size, and each real one is fetched when it is nearly in view.

/** The width and height of pictures, by their id. */
export type PictureSizes = Record<string, [width: number, height: number]>;

/** An empty picture: whatever the theme does with the real one, this one takes the same room. */
export const emptyPicture = (id: string, [width, height]: [number, number]) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" id="${id.replace(/[^\w-]/g, "")}" width="${Math.round(width)}" height="${Math.round(height)}"/>`)}`;

/** What the pages scroll in: a box of their own, or else the whole window. */
function scroller(page: HTMLElement | undefined): HTMLElement | null {
  for (let el = page?.parentElement; el; el = el.parentElement) if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  return null;
}

export function useNearPictures(sizes: () => PictureSizes | undefined) {
  /** From an empty picture to the address of the real one. */
  const real = new Map<string, string>();
  let watching: IntersectionObserver | null = null;

  function assetUrl(id: string): string {
    const address = `/api/assets/${encodeURIComponent(id)}`;
    const size = sizes()?.[id];
    if (!size) return address;
    const empty = emptyPicture(id, size);
    real.set(empty, address);
    return empty;
  }

  function show(img: HTMLImageElement) {
    const empty = img.getAttribute("src") ?? "";
    const address = real.get(empty);
    if (!address) return;
    img.src = address;
    // Also where the pages are made from: the next ones have it from the start, without a flicker.
    for (const i of img.closest(".sk-paged-root")?.querySelectorAll<HTMLImageElement>(".sk-source img") ?? []) if (i.getAttribute("src") === empty) i.src = address;
  }

  /** For @paginated: the pages are new. */
  function onPages({ pages }: Pick<PaginateResult, "pages">) {
    watching?.disconnect();
    const near = new IntersectionObserver(
      (seen) => {
        for (const { target, isIntersecting } of seen) {
          if (!isIntersecting) continue;
          near.unobserve(target);
          show(target as HTMLImageElement);
        }
      },
      { root: scroller(pages[0]), rootMargin: "1000px" },
    );
    watching = near;
    for (const page of pages) for (const img of page.querySelectorAll("img")) if (real.has(img.getAttribute("src") ?? "")) near.observe(img);
  }

  onBeforeUnmount(() => watching?.disconnect());
  return { assetUrl, onPages };
}
