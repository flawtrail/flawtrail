import type { Look } from "@flawtrail/core";

type Mode = Look["colorMode"];
const STORED = "flawtrail-color-mode"; // storageKey in nuxt.config.ts
const START = `${STORED}-start`;

/**
 * Light or dark on this device. The organisation decides what people start
 * with, for as long as they don't choose: START holds what they were started
 * with, or "own" once they chose.
 */
export function useAppearance() {
  const colorMode = useColorMode();
  const dark = computed(() => colorMode.value === "dark");
  const mode = computed(() => colorMode.preference as Mode);
  function choose(m: Mode) {
    colorMode.preference = m;
    try {
      localStorage.setItem(START, "own");
    } catch {
      // Storage is blocked: it lasts until the page is left.
    }
  }
  return { dark, mode, choose };
}

/**
 * For the head, before the color-mode module's own script reads what is
 * stored: the first paint is already right. "system" is what that module
 * stores for someone who never chose.
 */
export const startModeScript = (start: Mode) =>
  `try{var k=${JSON.stringify(STORED)},s=${JSON.stringify(START)},l=localStorage,p=l.getItem(k);if(!p||p===(l.getItem(s)||"system")){l.setItem(k,${JSON.stringify(start)});l.setItem(s,${JSON.stringify(start)})}}catch(e){}`;
