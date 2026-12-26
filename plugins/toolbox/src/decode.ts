import { fromBase64, fromText, toBase64, toBase64Url, toHex, toText, type Bytes } from "./bytes.ts";

// Every step takes bytes and gives bytes, so binary data survives in between.

/** Longer input is for a tool on the command line. */
export const MAX_INPUT = 1_000_000;
/** No step gives more than this, however well something was packed. */
export const MAX_OUTPUT = 4_000_000;

export type Group = "Decode" | "Unpack" | "Tidy" | "Encode";
export interface Step {
  id: string;
  name: string;
  group: Group;
  run(input: Bytes): Bytes | Promise<Bytes>;
}

/** A step from text to text. */
const onText = (change: (text: string) => string) => (input: Bytes) => fromText(change(textOf(input)));
function textOf(input: Bytes): string {
  const text = toText(input);
  if (text === null) throw new Error("This step needs text, and what it got isn't text.");
  return text;
}

function percentDecode(text: string): Bytes {
  const broken = /%(?![0-9a-f]{2})/i.exec(text);
  if (broken) throw new Error(`The % at character ${broken.index + 1} has no two hex digits after it.`);
  // To bytes, because %ff on its own isn't text.
  const input = fromText(text);
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] !== 0x25) out.push(input[i]!);
    else out.push(parseInt(String.fromCharCode(input[++i]!, input[++i]!), 16));
  }
  return Uint8Array.from(out);
}

// The names people meet in web pages and in payloads against them.
const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", Tab: "\t", NewLine: "\n",
  excl: "!", num: "#", dollar: "$", percnt: "%", lpar: "(", rpar: ")", ast: "*", plus: "+", comma: ",", period: ".", sol: "/", colon: ":", semi: ";", equals: "=", quest: "?", commat: "@",
  lsqb: "[", lbrack: "[", rsqb: "]", rbrack: "]", bsol: "\\", Hat: "^", lowbar: "_", grave: "`", lcub: "{", lbrace: "{", rcub: "}", rbrace: "}", vert: "|", verbar: "|",
  copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", sect: "§", deg: "°", middot: "·", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", shy: "\u00ad",
};
const character = (code: number) => (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "\ufffd" : String.fromCodePoint(code));
const htmlDecode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,8})|#(\d{1,8})|([a-z]{2,8}));/gi, (all, hex, decimal, name) => (hex ? character(parseInt(hex, 16)) : decimal ? character(Number(decimal)) : Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : all));

function hexDecode(text: string): Bytes {
  const digits = text.replace(/0x|\\x|[\s:,;-]/gi, "");
  const wrong = /[^0-9a-f]/i.exec(digits);
  if (wrong) throw new Error(`“${wrong[0]}” isn't a hex digit.`);
  if (digits.length % 2) throw new Error("There is an odd number of hex digits, so one is missing or too many.");
  return Uint8Array.from({ length: digits.length / 2 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
}

const unescape = (text: string) =>
  text.replace(/\\u\{([0-9a-f]{1,6})\}|(?:\\u|%u)([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, point, unit, byte) => (point ? character(parseInt(point, 16)) : String.fromCharCode(parseInt(unit ?? byte, 16))));

const rot13 = (text: string) =>
  text.replace(/[a-z]/gi, (c) => {
    const a = c <= "Z" ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - a + 13) % 26) + a);
  });

const unpack = (format: CompressionFormat, name: string) => async (input: Bytes) => {
  const out: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.length;
      // A small file can unpack to gigabytes.
      if (size > MAX_OUTPUT) {
        void reader.cancel().catch(() => undefined);
        break;
      }
      out.push(part.value);
    }
  } catch {
    throw new Error(`This isn't ${name}, or it is cut off.`);
  }
  if (size > MAX_OUTPUT) throw tooMuch();
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of out) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
const tooMuch = () => new Error("More than 4 MB comes out of this step, so it stops here.");

/** Puts line breaks into JSON. Works on the text, so long numbers and double keys stay as they are. */
export function prettyJson(text: string): string {
  try {
    JSON.parse(text);
  } catch (e) {
    throw new Error(`This isn't JSON. The browser says: ${(e as Error).message}`);
  }
  let out = "";
  let depth = 0;
  let before = "";
  let opened = false;
  for (const token of text.match(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? []) {
    const closes = token === "}" || token === "]";
    if (closes) depth--;
    // Nothing inside: {} and [] stay on one line.
    if (before === "," || opened !== closes) out += `\n${"  ".repeat(depth)}`;
    else if (before === ":") out += " ";
    out += token;
    opened = token === "{" || token === "[";
    if (opened) depth++;
    before = token;
    if (out.length > MAX_OUTPUT) throw tooMuch();
  }
  return out;
}

const HTML_SPECIAL: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const STEPS: Step[] = [
  { id: "base64", name: "Base64 decode", group: "Decode", run: (b) => fromBase64(textOf(b)) },
  { id: "base64url", name: "Base64url decode", group: "Decode", run: (b) => fromBase64(textOf(b), true) },
  { id: "url", name: "URL decode", group: "Decode", run: (b) => percentDecode(textOf(b)) },
  { id: "form", name: "URL decode, + is a space", group: "Decode", run: (b) => percentDecode(textOf(b).replace(/\+/g, " ")) },
  { id: "html", name: "HTML entities decode", group: "Decode", run: onText(htmlDecode) },
  { id: "hex", name: "Hex decode", group: "Decode", run: (b) => hexDecode(textOf(b)) },
  { id: "unicode", name: "Unicode escapes decode", group: "Decode", run: onText(unescape) },
  { id: "rot13", name: "ROT13", group: "Decode", run: onText(rot13) },
  { id: "gzip", name: "Gzip unpack", group: "Unpack", run: unpack("gzip", "gzip") },
  { id: "zlib", name: "Deflate unpack (zlib)", group: "Unpack", run: unpack("deflate", "deflate with a zlib header") },
  { id: "deflate", name: "Deflate unpack (raw)", group: "Unpack", run: unpack("deflate-raw", "raw deflate") },
  { id: "json", name: "JSON with line breaks", group: "Tidy", run: onText(prettyJson) },
  { id: "to-base64", name: "Base64 encode", group: "Encode", run: (b) => fromText(toBase64(b)) },
  { id: "to-base64url", name: "Base64url encode", group: "Encode", run: (b) => fromText(toBase64Url(b)) },
  { id: "to-url", name: "URL encode", group: "Encode", run: onText((t) => encodeURIComponent(t).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)) },
  { id: "to-html", name: "HTML entities encode", group: "Encode", run: onText((t) => t.replace(/[&<>"']/g, (c) => HTML_SPECIAL[c]!)) },
  { id: "to-hex", name: "Hex encode", group: "Encode", run: (b) => fromText(toHex(b)) },
  { id: "to-unicode", name: "Unicode escapes encode", group: "Encode", run: onText((t) => t.replace(/[^\x20-\x7e]|\\/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)) },
];
export const stepById = (id: string): Step => STEPS.find((s) => s.id === id)!;

export type Result = { bytes: Bytes } | { error: string };

/** The result of each step. A step that fails is the last one. */
export async function runSteps(input: string, ids: string[]): Promise<Result[]> {
  if (input.length > MAX_INPUT) throw new Error("This is too long for the browser. Paste at most a million characters.");
  const results: Result[] = [];
  let bytes = fromText(input);
  for (const id of ids) {
    try {
      bytes = await stepById(id).run(bytes);
      if (bytes.length > MAX_OUTPUT) throw tooMuch();
      results.push({ bytes });
    } catch (e) {
      results.push({ error: (e as Error).message });
      break;
    }
  }
  return results;
}

const packedAs = (b: Bytes) => (b[0] === 0x1f && b[1] === 0x8b ? "gzip" : b[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1]!) ? "zlib" : null);
const isJson = (text: string) => {
  try {
    return /^[{[]/.test(text) && !!JSON.parse(text);
  } catch {
    return false;
  }
};

/** Which step looks right for this, or null. */
function likely(bytes: Bytes): string | null {
  const text = toText(bytes)?.trim();
  if (text === undefined) return packedAs(bytes);
  if (isJson(text)) return "json";
  if (/%[0-9a-f]{2}/i.test(text)) return "url";
  if (unescape(text) !== text) return "unicode";
  if (htmlDecode(text) !== text) return "html";
  if (text.length < 8) return null;
  if (/^(?:0x)?[0-9a-f\s:]+$/i.test(text)) return "hex";
  if (/^[\w-]+={0,2}$/.test(text) && /[_-]/.test(text)) return "base64url";
  return /^[A-Za-z0-9+/\s]+={0,2}$/.test(text) ? "base64" : null;
}

/** Steps that lead from the input to something readable. Empty when nothing fits. */
export async function guessSteps(input: string): Promise<string[]> {
  const ids: string[] = [];
  if (input.length > MAX_INPUT) return ids;
  let bytes = fromText(input);
  while (ids.length < 8) {
    const id = likely(bytes);
    if (!id) break;
    try {
      bytes = await stepById(id).run(bytes);
    } catch {
      break;
    }
    // A word can look like Base64. It only is when something readable comes out.
    if (toText(bytes) === null && !packedAs(bytes)) break;
    ids.push(id);
    if (id === "json") break;
  }
  return ids;
}
