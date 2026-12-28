import { useEventListener } from "@vueuse/core";

/**
 * Goes somewhere that may still be on its way, such as a TODO in an editor that is
 * loading. `go` says whether it got there. If not, `retry` tries again, until somebody
 * does something else: then they stay where they are.
 */
export function useSoon() {
  let waiting: (() => boolean) | null = null;
  function retry(): boolean {
    if (!waiting?.()) return false;
    waiting = null;
    return true;
  }
  function soon(go: () => boolean): boolean {
    waiting = go;
    return retry();
  }
  useEventListener(["pointerdown", "keydown"], () => (waiting = null), { capture: true });
  return { soon, retry };
}
