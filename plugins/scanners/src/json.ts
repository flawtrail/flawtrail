// Small helpers for reports in JSON.

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
export const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
/** A value deep inside: at(finding, "metadata", "event_code"). */
export const at = (v: unknown, ...path: (string | number)[]): unknown => path.reduce<unknown>((o, key) => (o && typeof o === "object" && Object.hasOwn(o, key) ? (o as Json)[key] : undefined), v);

const [QUOTE, SLASH, OPEN, CLOSE] = [...'"\\{}'].map((c) => c.charCodeAt(0));

/**
 * The objects of a list one after the other. A whole cloud account doesn't fit
 * in memory at once. `cut` is called when the text ends in the middle of one.
 */
export function* jsonObjects(text: string, cut: () => void): Generator<Json> {
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) {
      // To the end of the text in quotes: a quote with an even number of \ before it.
      for (;;) {
        i = text.indexOf('"', i + 1);
        if (i < 0) return cut();
        let slashes = 0;
        while (text.charCodeAt(i - 1 - slashes) === SLASH) slashes++;
        if (slashes % 2 === 0) break;
      }
    } else if (c === OPEN) {
      if (depth++ === 0) from = i;
    } else if (c === CLOSE && depth > 0 && --depth === 0) yield parse(text.slice(from, i + 1)) as Json;
  }
  if (depth > 0) cut();
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("This isn't valid JSON. Import the file as the scanner wrote it.");
  }
}
