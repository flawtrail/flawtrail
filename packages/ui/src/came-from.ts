import { watch, type Ref } from "vue";

/** The item of a menu is gone once it is pressed. What stays is the button that opened the menu. */
function whatStays(el: Element | null): HTMLElement | null {
  const menu = el?.closest("[role=menu]");
  if (!menu) return el === document.body ? null : (el as HTMLElement | null);
  const opener = document.getElementById(menu.getAttribute("aria-labelledby") ?? "");
  return opener && !menu.contains(opener) ? whatStays(opener) : null;
}

/** Where the keyboard goes back to when a dialog or a sheet closes: what was pressed to open it. */
export function useCameFrom(open: Ref<boolean>): () => HTMLElement | null {
  let from: HTMLElement | null = null;
  if (typeof document !== "undefined") watch(open, (now) => now && (from = whatStays(document.activeElement)), { immediate: true, flush: "sync" });
  return () => (from?.isConnected ? from : null);
}
