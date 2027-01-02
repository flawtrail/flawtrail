import { useEventListener } from "@vueuse/core";

export interface LeaveGuard {
  /** Whether somebody is being asked now. */
  open: WritableComputedRef<boolean>;
  /** True when there is nothing to lose, or what they answer. */
  ask: () => boolean | Promise<boolean>;
  settle: (choice: "save" | "discard" | "stay") => void;
}
/** Leaving a form with changes in it asks first, in the page (LeaveDialog.vue) and not in a browser dialog. */
export function useLeaveGuard(dirty: Ref<boolean>, save: () => Promise<boolean>, discard?: () => void): LeaveGuard {
  const waiting = shallowRef<((go: boolean) => void) | null>(null);
  const ask = () => (dirty.value ? new Promise<boolean>((resolve) => (waiting.value = resolve)) : true);
  function settle(choice: "save" | "discard" | "stay") {
    const resolve = waiting.value;
    waiting.value = null;
    if (!resolve) return;
    if (choice === "save") return void save().then(resolve);
    if (choice === "discard") discard?.();
    resolve(choice === "discard");
  }
  onBeforeRouteLeave(ask);
  useEventListener(import.meta.client ? window : null, "beforeunload", (e: BeforeUnloadEvent) => {
    if (dirty.value) e.preventDefault();
  });
  return { ask, settle, open: computed({ get: () => !!waiting.value, set: (on) => !on && settle("stay") }) };
}
