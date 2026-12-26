import { useLocalStorage } from "@vueuse/core";

/** Whether a pasted HTTP message loses its cookies and the headers nobody needs. Kept in this browser. */
export function useStripHttp() {
  return { on: useLocalStorage("flawtrail-strip-http", true) };
}
