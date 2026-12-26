import { useId } from "vue";
export type ClassValue = string | false | null | undefined | 0 | ClassValue[] | Record<string, unknown>;

/** Minimal class joiner (strings, arrays, { cls: condition } objects). */
export function cx(...values: ClassValue[]): string {
  const out: string[] = [];
  const add = (v: ClassValue) => {
    if (!v) return;
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else for (const [k, on] of Object.entries(v)) if (on) out.push(k);
  };
  values.forEach(add);
  return out.join(" ");
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** What an input's aria-describedby says when Field shows a help text or an error for it. */
export const aboutField = (id: string, text: string | null | undefined): string | undefined => (text ? `${id}-about` : undefined);

/** "Mod+Shift+K" → ["Ctrl", "Shift", "K"] (⌘ ⇧ K on macOS). */
export function shortcutKeys(shortcut: string): string[] {
  return shortcut.split("+").map((k) => {
    const key = k.trim();
    if (key === "Mod") return isMac ? "⌘" : "Ctrl";
    if (key === "Shift") return isMac ? "⇧" : "Shift";
    if (key === "Alt") return isMac ? "⌥" : "Alt";
    if (key === "Enter") return "↵";
    if (key === "Backspace") return "⌫";
    if (key === "ArrowUp") return "↑";
    if (key === "ArrowDown") return "↓";
    return key.length === 1 ? key.toUpperCase() : key;
  });
}

/**
 * A stable element id for the current component. Uses Vue's useId, so the
 * server and the browser agree on it; call it in setup.
 */
export function uid(prefix = "sk"): string {
  return `${prefix}-${useId()}`;
}
