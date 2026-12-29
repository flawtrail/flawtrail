// CSS written by component authors and theme designers. It is untrusted: an
// imported theme can come from anywhere. Two rules hold for all of it:
//   * it loads nothing from outside this installation, because a request to
//     another host can carry report content with it;
//   * it styles only its own component or document (see scopedCss).
import { MAX_CSS_BYTES, byteLength } from "./limits";
import { LOCAL_URL } from "./sanitize";

/** Functions that load a URL given as a plain string, or that no report needs. */
const LOADING_FUNCTIONS = new Set(["image-set", "-webkit-image-set", "image", "src", "cross-fade", "-webkit-cross-fade", "expression"]);
/** At-rules that work inside a scoped block. Others (@import, @font-face, …) are dropped. */
const AT_RULES = new Set(["media", "supports", "container", "layer", "starting-style"]);
const SAFE_POSITION = /^\s*(?:static|relative|absolute|sticky|inherit|initial|unset)\s*(?:!\s*important\s*)?$/i;

const isName = (c: string | undefined) => c !== undefined && (/[\w-]/.test(c) || c > "\u007f");
const isSpace = (c: string | undefined) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
const isNewline = (c: string | undefined) => c === "\n" || c === "\r" || c === "\f";

/** End of the string starting at `i`, past its closing quote. A string ends at a line break, as in CSS. */
function stringEnd(s: string, i: number): { end: number; body: string } {
  let j = i + 1;
  while (j < s.length && s[j] !== s[i] && !isNewline(s[j])) j++;
  return { end: s[j] === s[i] ? j + 1 : j, body: s.slice(i + 1, j) };
}

/** Without comments, escapes and `<`, so that what is checked is what the browser reads. */
function plainCss(css: string): string {
  const s = css.replace(/[\\<\0]/g, "");
  let out = "";
  for (let i = 0; i < s.length; ) {
    if (s[i] === '"' || s[i] === "'") {
      const { end } = stringEnd(s, i);
      out += s.slice(i, end);
      i = end;
    } else if (s[i] === "/" && s[i + 1] === "*") {
      const end = s.indexOf("*/", i + 2);
      i = end < 0 ? s.length : end + 2;
      // Keeps `ur/**/l(` two tokens, and `/`, a comment and `*` from starting another one.
      const before = out[out.length - 1];
      if ((isName(before) && isName(s[i])) || (before === "/" && s[i] === "*")) out += " ";
    } else out += s[i++];
  }
  return out;
}

/** Past the bracketed block that opens at `i`. */
function blockEnd(s: string, i: number): number {
  let depth = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '"' || c === "'") {
      i = stringEnd(s, i).end;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if ((c === ")" || c === "]" || c === "}") && --depth === 0) return i + 1;
    i++;
  }
  return i;
}

/** Past an at-rule: its `;` or its block, but never the end of the block around it. */
function atRuleEnd(s: string, i: number): number {
  while (i < s.length) {
    const c = s[i]!;
    if (c === '"' || c === "'") i = stringEnd(s, i).end;
    else if (c === ";") return i + 1;
    else if (c === "{") return blockEnd(s, i);
    else if (c === "}") return i;
    else if (c === "(" || c === "[") i = blockEnd(s, i);
    else i++;
  }
  return i;
}

const CLOSER: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/**
 * CSS that loads nothing external and whose brackets balance the way a
 * browser counts them. Reads the text once, so its cost is linear.
 */
export function sanitizeComponentCss(css: string, maxBytes = MAX_CSS_BYTES): string {
  let text = String(css ?? "");
  if (byteLength(text) > maxBytes) text = text.slice(0, maxBytes);
  const s = plainCss(text);
  const open: string[] = [];
  let out = "";
  /** Last character that isn't space: tells a declaration from a selector. */
  let last = "";
  const put = (t: string) => {
    out += t;
    for (let k = t.length - 1; k >= 0; k--) {
      if (!isSpace(t[k])) {
        last = t[k]!;
        break;
      }
    }
  };
  for (let i = 0; i < s.length; ) {
    const c = s[i]!;
    if (c === '"' || c === "'") {
      const { end, body } = stringEnd(s, i);
      put(c + body + c);
      i = end;
    } else if (c === "@") {
      let j = i + 1;
      while (isName(s[j])) j++;
      if (AT_RULES.has(s.slice(i + 1, j).toLowerCase())) {
        put(s.slice(i, j));
        i = j;
      } else {
        i = atRuleEnd(s, j);
        out += " ";
      }
    } else if (isName(c)) {
      let j = i + 1;
      while (isName(s[j])) j++;
      const name = s.slice(i, j).toLowerCase();
      if (s[j] === "(" && name === "url") {
        let k = j + 1;
        while (isSpace(s[k])) k++;
        let url: string;
        let quote = '"';
        if (s[k] === '"' || s[k] === "'") {
          quote = s[k]!;
          url = stringEnd(s, k).body;
          k = blockEnd(s, j);
        } else {
          const end = s.indexOf(")", k);
          url = s.slice(k, end < 0 ? s.length : end).replace(/["'\s(]/g, "");
          k = end < 0 ? s.length : end + 1;
        }
        put(LOCAL_URL.test(url.trim()) ? `url(${quote}${url.trim()}${quote})` : "none");
        i = k;
      } else if (s[j] === "(" && LOADING_FUNCTIONS.has(name)) {
        put("none");
        i = blockEnd(s, j);
      } else {
        const declares = name === "position" && (last === "" || last === "{" || last === ";" || last === "}");
        put(s.slice(i, j));
        i = j;
        while (declares && isSpace(s[i])) i++;
        if (declares && s[i] === ":") {
          // A report never needs to float over the app's own controls.
          let k = i + 1;
          while (k < s.length && s[k] !== ";" && s[k] !== "}" && s[k] !== "{") k++;
          const value = s.slice(i + 1, k);
          put(SAFE_POSITION.test(value) ? `:${value}` : ":static");
          i = k;
        }
      }
    } else if (c === "(" || c === "[" || c === "{") {
      open.push(CLOSER[c]!);
      put(c);
      i++;
    } else if (c === ")" || c === "]" || c === "}") {
      if (open[open.length - 1] === c) {
        open.pop();
        put(c);
      } else out += " "; // What stood on both sides must not become one word, or the start of a comment.
      i++;
    } else {
      if (isSpace(c)) out += c;
      else put(c);
      i++;
    }
  }
  return out + open.reverse().join("");
}

/**
 * A `style` attribute's value. Vue takes text, an object or a list of those.
 */
export function sanitizeStyle(v: unknown): unknown {
  if (typeof v === "string") return sanitizeComponentCss(v);
  if (Array.isArray(v)) return v.map(sanitizeStyle);
  if (v === null || typeof v !== "object") return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    // A name with a colon or semicolon in it would be declarations of its own.
    if (!/^(--)?[a-z][\w-]*$|^-[a-z][a-z-]*$/i.test(k)) continue;
    if (typeof x === "number") out[k] = x;
    else if (typeof x !== "string") continue;
    else if (k.toLowerCase() === "position") out[k] = SAFE_POSITION.test(x) ? x : "static";
    else out[k] = sanitizeComponentCss(x);
  }
  return out;
}

/**
 * Sanitized CSS that applies only inside `root`. Nesting alone isn't enough:
 * `:not(&)` or `body:has(&)` in a nested rule matches the whole page. @scope
 * limits what any selector can match; `:scope:scope` keeps the weight the
 * rules had when nested under two classes.
 */
export function scopedCss(root: string, css: string): string {
  return `@scope (${root}) {\n:scope:scope {\n${css}\n}\n}`;
}

/**
 * The same CSS with `--from: "styles.css:12"` in each rule: the file and line it was written on.
 * What the browser reads has no lines of the theme any more. `before`: the lines of the file
 * that come before it. `skip` finds the end of what a template works out.
 */
export function withPlaces(css: string, file: string, before = 0, skip: (css: string, i: number) => number = () => -1): string {
  let out = "";
  let line = before + 1;
  /** What stands before the next `{`, and where that began. */
  let prelude = "";
  let at = line;
  for (let i = 0; i < css.length; ) {
    const c = css[i]!;
    let end = skip(css, i);
    const worked = end > 0;
    if (!worked) {
      if (c === '"' || c === "'") end = stringEnd(css, i).end;
      else if (c === "/" && css[i + 1] === "*") end = css.indexOf("*/", i + 2) < 0 ? css.length : css.indexOf("*/", i + 2) + 2;
      else end = i + 1;
    }
    const part = css.slice(i, end);
    out += part;
    if (c === ";" || c === "}" || (worked && /^\{\{\s*(?:[#/]|else\b)/.test(part))) prelude = "";
    else if (c === "{" && !worked) {
      if (prelude && !prelude.startsWith("@")) out += `--from:"${file}:${at}";`;
      prelude = "";
    } else if (!isSpace(c) && !part.startsWith("/*")) {
      if (!prelude) at = line;
      prelude += part;
    }
    line += part.split("\n").length - 1;
    i = end;
  }
  return out;
}

export type CustomCssSource = { name: string; css?: string | null };

/** The CSS of every component that has some, each limited to its own output. */
export function buildCustomComponentCss(list: CustomCssSource[]): string {
  return list
    .filter((c) => /^[a-z][a-z0-9-]*$/.test(c.name) && (c.css ?? "").trim())
    .map((c) => scopedCss(`.sk-doc .sk-custom--${c.name}`, sanitizeComponentCss(c.css ?? "")))
    .join("\n");
}
