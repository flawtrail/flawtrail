import { readColor } from "@flawtrail/core";
import { shallowRef } from "vue";

const KEPT = 8;

/** The colours somebody chose last, the newest first, until the page is loaded again. For places that offer them again. */
export const usedColors = shallowRef<string[]>([]);

export function rememberColor(color: string) {
  usedColors.value = [color, ...usedColors.value.filter((c) => c !== color)].slice(0, KEPT);
}

/** The whole colour that is pasted. Three signs can also be a number, or a part of a code. */
export function pastedColor(e: ClipboardEvent): string | null {
  const text = e.clipboardData?.getData("text/plain").trim() ?? "";
  return text.length > 3 ? readColor(text) : null;
}
