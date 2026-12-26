// Between text and bytes. Nothing here guesses: what isn't text says so.

export type Bytes = Uint8Array<ArrayBuffer>;

export const fromText = (text: string): Bytes => new TextEncoder().encode(text);

/** The text these bytes are, or null when they aren't text a person can read. */
export function toText(bytes: Bytes): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    // Tabs and line ends are fine, other control characters mean that it is something else.
    return /[\0-\x08\x0b\x0e-\x1f\x7f]/.test(text) ? null : text;
  } catch {
    return null;
  }
}

export const toHex = (bytes: Bytes, between = ""): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(between);

export function toBase64(bytes: Bytes): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
export const toBase64Url = (bytes: Bytes): string => toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

/** Reads Base64 or, with `url`, Base64url. Line breaks and missing = signs are fine, anything else is an error that says where. */
export function fromBase64(text: string, url = false): Bytes {
  const name = url ? "Base64url" : "Base64";
  const packed = text.replace(/\s/g, "");
  const body = packed.replace(/={1,2}$/, "");
  const wrong = (url ? /[^A-Za-z0-9_-]/ : /[^A-Za-z0-9+/]/).exec(body);
  if (wrong) {
    const other = (url ? /[+/]/ : /[_-]/).test(wrong[0]) ? ` It looks like ${url ? "Base64" : "Base64url"}.` : "";
    throw new Error(`Character ${wrong.index + 1}, “${wrong[0]}”, isn't ${name}.${other}`);
  }
  if (body.length % 4 === 1) throw new Error(`This ${name} is cut off: one character is missing or too many.`);
  const binary = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
