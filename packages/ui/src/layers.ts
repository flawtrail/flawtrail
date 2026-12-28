import { onScopeDispose, readonly, ref, watch, type Ref } from "vue";

const BOTTOM = 60;
const inUse: number[] = [];

/**
 * How high a dialog or a sheet lies: over everything that was open before it,
 * whatever the order in the template. Its backdrop takes the same number, so
 * that it dims what is below. Menus and popovers start at 70.
 */
export function useLayer(open: Ref<boolean>): Readonly<Ref<number>> {
  // It stays when it closes, or it would drop under the others while it fades.
  const layer = ref(BOTTOM);
  if (typeof document === "undefined") return readonly(layer);
  let mine: number | null = null;
  const leave = () => {
    if (mine !== null) inUse.splice(inUse.indexOf(mine), 1);
    mine = null;
  };
  watch(
    open,
    (now) => {
      leave();
      if (now) inUse.push((mine = layer.value = Math.max(BOTTOM - 1, ...inUse) + 1));
    },
    { immediate: true },
  );
  onScopeDispose(leave);
  return readonly(layer);
}
