import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from "vue";

// Undo and redo for something that is edited in many places, such as a theme:
// its fields, its colours, its code. Every change is a step, wherever it was
// made. Typing in one field is one step until there is a pause. So is dragging
// a slider or a colour, until it is let go.

const PAUSE = 800;
const STEPS = 100;

/** Where two values first differ. `typed` when it is one text or number that became another. */
export function firstChange(a: unknown, b: unknown, path: string[] = []): { path: string[]; typed: boolean } | null {
  if (a === b) return null;
  const parts = [a, b].map((v) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null));
  const lists = [a, b].map((v) => (Array.isArray(v) ? v.length : -1));
  if (!parts[0] || !parts[1] || lists[0] !== lists[1]) return { path, typed: typeof a === typeof b && (typeof a === "string" || typeof a === "number") };
  for (const k of new Set([...Object.keys(parts[0]), ...Object.keys(parts[1])])) {
    const change = firstChange(parts[0][k], parts[1][k], [...path, k]);
    if (change) return change;
  }
  return null;
}

/**
 * `read` gives everything a step covers, as plain data; `write` puts it back.
 * `undo` and `redo` return where the change was, or null when there is none.
 */
export function useUndo<T>(read: () => T, write: (value: T) => void) {
  const past = shallowRef<string[]>([]);
  const future = shallowRef<string[]>([]);
  let now = JSON.stringify(read());
  let typing = { where: "", at: 0, press: 0 };

  // The press that is held now, or 0. Somebody who drags also stops to look.
  let presses = 0;
  let held = 0;
  if (typeof window !== "undefined") {
    const listening = new AbortController();
    const listen = (type: string, then: () => void) => window.addEventListener(type, then, { capture: true, signal: listening.signal });
    listen("pointerdown", () => (held = ++presses));
    for (const end of ["pointerup", "pointercancel"]) listen(end, () => (held = 0));
    onScopeDispose(() => listening.abort());
  }

  function record() {
    const next = JSON.stringify(read());
    if (next === now) return;
    const change = firstChange(JSON.parse(now), JSON.parse(next));
    const where = change?.typed ? change.path.join("\0") : "";
    const goesOn = !!where && where === typing.where && ((!!held && held === typing.press) || Date.now() - typing.at < PAUSE);
    // Typed and taken away again: nothing changed.
    const undone = goesOn && past.value.at(-1) === next;
    if (undone) past.value = past.value.slice(0, -1);
    else if (!goesOn) past.value = [...past.value, now].slice(-STEPS);
    future.value = [];
    typing = undone ? { where: "", at: 0, press: 0 } : { where, at: Date.now(), press: held };
    now = next;
  }
  // After everything else, so what follows from a change is in the same step.
  watch(read, record, { deep: true, flush: "post" });

  function step(from: ShallowRef<string[]>, to: ShallowRef<string[]>): string[] | null {
    record();
    const target = from.value.at(-1);
    if (target === undefined) return null;
    const change = firstChange(JSON.parse(now), JSON.parse(target));
    from.value = from.value.slice(0, -1);
    to.value = [...to.value, now];
    now = target;
    typing = { where: "", at: 0, press: 0 };
    write(JSON.parse(target) as T);
    return change?.path ?? [];
  }
  /** Start over from here. For changes the server made too, which a step back here would only half undo. */
  function forget() {
    past.value = [];
    future.value = [];
    now = JSON.stringify(read());
    typing = { where: "", at: 0, press: 0 };
  }
  return {
    forget,
    undo: () => step(past, future),
    redo: () => step(future, past),
    canUndo: computed(() => past.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
  };
}
