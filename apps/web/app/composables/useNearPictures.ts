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
  /** The empty ones whose real picture has been shown. */
  const seen = new Set<string>();
  let watching: IntersectionObserver | null = null;

  function assetUrl(id: string): string {
    const address = lightAssetUrl(id);
    const size = sizes()?.[id];
    if (!size) return address;
    const empty = emptyPicture(id, size);
    real.set(empty, address);
    return empty;
  }

  function show(page: HTMLElement, all = true) {
    for (const img of page.querySelectorAll("img")) {
      const empty = img.getAttribute("src") ?? "";
      const address = real.get(empty);
      if (!address || !(all || seen.has(empty))) continue;
      seen.add(empty);
      img.src = address;
    }
  }

  /** For @shown: pages that are new on the screen. */
  function onPages(pages: HTMLElement[]) {
    // One that was made again has the pictures that were there already, without a flicker.
    for (const page of pages) show(page, false);
    const waiting = pages.filter((page) => Array.from(page.querySelectorAll("img")).some((img) => real.has(img.getAttribute("src") ?? "")));
    if (!waiting.length) return;
    if (!watching || (watching.root && !watching.root.contains(waiting[0]!))) {
      watching?.disconnect();
      const near = new IntersectionObserver(
        (found) => {
          for (const { target, isIntersecting } of found) {
            if (!isIntersecting) continue;
            near.unobserve(target);
            show(target as HTMLElement);
          }
        },
        { root: scroller(waiting[0]), rootMargin: "1000px" },
      );
      watching = near;
    }
    for (const page of waiting) watching.observe(page);
  }

  onBeforeUnmount(() => watching?.disconnect());
  return { assetUrl, onPages };
}
