/** Dragging one row of a list to another place. By keyboard the row's grip is a menu with Move up and Move down. */
export function useReorder(move: (from: number, to: number) => void) {
  const dragging = ref<number | null>(null);
  const over = ref<number | null>(null);
  const stop = () => (dragging.value = over.value = null);
  return (i: number) => ({
    draggable: true,
    class: dragging.value === i ? "opacity-40" : over.value === i && dragging.value !== null ? "bg-accent-soft" : "",
    onDragstart: (e: DragEvent) => {
      dragging.value = i;
      e.dataTransfer?.setData("text/plain", String(i));
    },
    // Something else that is dragged over the page, a file for one, has no place in the list.
    onDragover: (e: DragEvent) => {
      if (dragging.value === null) return;
      e.preventDefault();
      over.value = i;
    },
    onDrop: (e: DragEvent) => {
      if (dragging.value === null) return;
      e.preventDefault();
      if (dragging.value !== i) move(dragging.value, i);
      stop();
    },
    onDragend: stop,
  });
}
/** The list with one of them somewhere else. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
