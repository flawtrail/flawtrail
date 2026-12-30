import { withoutSecrets } from "../secrets";

// What a source sent, before it is kept: without passwords, cookies and tokens, and
// not longer than an administrator allows. What was taken out or cut is listed by its
// path, so that whoever reads it knows the difference between empty and gone.

const SECRET_KEYS =
  /^(?:(?:proxy-|x-)?auth(?:orization|entication)?(?:-token)?|(?:set-)?cookies?2?|(?:x-)?(?:api|access|auth|csrf|xsrf|session|refresh|id|bearer|amz-security)[-_]?(?:key|token|secret)|(?:client|shared)[-_]?secret|secret|pass(?:word|wd|phrase)?|pwd|private[-_]?key|session(?:[-_]?id)?|jsessionid|phpsessid|credentials?)$/i;
export const REMOVED = "[removed]";
const MAX_DEPTH = 40;

export interface CleanLimits {
  /** All of it, as JSON. */
  bytes: number;
  /** One text in it. */
  text: number;
}
export const CLEAN_LIMITS: CleanLimits = { bytes: 256 * 1024, text: 32 * 1024 };

export interface Cleaned {
  value: unknown;
  removed: string[];
  cut: string[];
}

/** Lines of headers in a banner or a response: the names stay. */
const HEADER_LINE = /^((?:set-)?cookie2?|(?:proxy-)?authorization|x-[\w-]*(?:token|key|secret)|(?:api|auth|access)-(?:key|token))([ \t]*:[ \t]*)(?!\[removed\])(\S.*)$/gim;

/** One text without what is secret. */
export function cleanText(raw: string): { text: string; removed: boolean } {
  // "443", "nginx": every pattern needs one of these signs, or a key of at least 14 characters. A large scan has a million of them.
  if (raw.length < 14 && !/[\s:=$\0]/.test(raw)) return { text: raw, removed: false };
  // PostgreSQL has no place for this one.
  const text = raw.replaceAll("\0", "\uFFFD").replace(HEADER_LINE, `$1$2${REMOVED}`);
  const { text: bare, found } = withoutSecrets(text);
  return { text: bare, removed: found.length > 0 || text.includes(REMOVED) !== raw.includes(REMOVED) };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Keeps the order, every repeat, and false, 0, "", null and what isn't there as they are. */
export function clean(value: unknown, limits: CleanLimits = CLEAN_LIMITS): Cleaned {
  const removed: string[] = [];
  const cut: string[] = [];
  let room = limits.bytes;
  const walk = (v: unknown, path: string, depth: number): unknown => {
    if (typeof v === "string") {
      const { text, removed: gone } = cleanText(v);
      if (gone) removed.push(path);
      const most = Math.min(limits.text, Math.max(0, room));
      room -= Math.min(text.length, most);
      if (text.length <= most) return text;
      cut.push(path);
      return `${text.slice(0, most)}…`;
    }
    room -= 8;
    if (v === null || typeof v !== "object") return typeof v === "bigint" ? v.toString() : v;
    if (depth > MAX_DEPTH || room <= 0) {
      cut.push(path);
      return null;
    }
    if (Array.isArray(v)) {
      const kept: unknown[] = [];
      for (const [i, item] of v.entries()) {
        if (room <= 0) {
          cut.push(`${path}[${i}…]`);
          break;
        }
        kept.push(walk(item, `${path}[${i}]`, depth + 1));
      }
      return kept;
    }
    const out: [string, unknown][] = [];
    const header = "name" in v && typeof v.name === "string" && SECRET_KEYS.test(v.name);
    for (const [key, item] of Object.entries(v)) {
      const at = path ? `${path}.${key}` : key;
      if (room <= 0) {
        cut.push(at);
        continue;
      }
      room -= key.length;
      // { name: "Set-Cookie", value: "…" }, as some write their headers.
      if ((SECRET_KEYS.test(key) || (header && key === "value")) && item !== null && item !== "" && typeof item !== "boolean" && typeof item !== "number") {
        removed.push(at);
        out.push([key, Array.isArray(item) ? item.map(() => REMOVED) : REMOVED]);
      } else out.push([key, walk(item, at, depth + 1)]);
    }
    // __proto__ from a file is a key like any other.
    return Object.fromEntries(out);
  };
  return { value: walk(value, "", 0), removed, cut };
}

/** The same content always gives the same text, whatever order its keys came in. For comparing, never for keeping. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v === undefined ? null : v)).join(",")}]`;
  if (value instanceof Date) return JSON.stringify(value);
  if (isObject(value)) return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
