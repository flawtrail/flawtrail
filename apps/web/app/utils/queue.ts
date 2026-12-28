/** Brings a line of a list (QueueItem) into view, and the focus along when it is in that list. */
export function showInQueue(id: string | null): void {
  void nextTick(() => {
    const line = document.querySelector(`[data-queue="${id}"]`);
    line?.scrollIntoView({ block: "nearest" });
    if (document.activeElement?.closest("[data-queue]")) line?.querySelector("button")?.focus({ preventScroll: true });
  });
}
