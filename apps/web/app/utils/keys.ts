// When a key is a shortcut, and when it belongs to something else.

/** Somebody is writing there, so a letter is a letter. A box to tick takes only the space bar. */
export function isWriting(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || !!el.closest?.("[contenteditable=true], input:not([type=checkbox], [type=radio]), textarea, select"));
}

/** A dialog, menu or popover lies over the page and has the keys. */
export function hasOverlay(): boolean {
  return !!document.querySelector('[data-part="content"][data-state="open"]:is([data-scope="dialog"], [data-scope="menu"], [data-scope="popover"])');
}

/** Whether a page's own shortcuts should leave this key alone: also when this person has turned them off (useSingleKeys). */
export function keyTaken(ev: KeyboardEvent): boolean {
  return ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || isWriting(ev.target) || hasOverlay() || document.documentElement.dataset.singleKeys === "off";
}
