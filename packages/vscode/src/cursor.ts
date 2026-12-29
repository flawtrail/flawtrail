// Where in a template somebody is.

export type Cursor =
  /** In the name of a tag. */
  | { in: "tag"; from: number }
  /** In the name of an attribute. `has`: the others on this tag. */
  | { in: "attribute"; from: number; tag: string; has: string[] }
  /** In an attribute that is text. */
  | { in: "value"; from: number; tag: string; attribute: string }
  /** In what is worked out: {{ … }}, a bound attribute or a directive. */
  | { in: "expression"; from: number; tag?: string; attribute?: string };

const NAME = /[\w-]/;
const isBound = (attribute: string) => attribute.startsWith(":") || attribute.startsWith("v-");

/** Undefined in plain text and in comments. */
export function cursorAt(text: string, offset: number): Cursor | undefined {
  for (let i = 0; i < offset; ) {
    if (text.startsWith("<!--", i)) i = after(text, "-->", i + 4);
    else if (text.startsWith("{{", i)) {
      const end = text.indexOf("}}", i + 2);
      if (end < 0 || offset <= end) return offset >= i + 2 ? { in: "expression", from: i + 2 } : undefined;
      i = end + 2;
    } else if (text[i] === "<" && (offset === i + 1 || /[a-z]/i.test(text[i + 1] ?? ""))) {
      const at = inTag(text, i + 1, offset);
      if (typeof at !== "number") return at.cursor;
      i = at;
    } else i++;
  }
  return undefined;
}

/** The cursor when it is in this tag, or where the tag ends. */
function inTag(text: string, start: number, offset: number): number | { cursor: Cursor | undefined } {
  let i = start;
  while (NAME.test(text[i] ?? "")) i++;
  if (offset <= i) return { cursor: { in: "tag", from: start } };
  const tag = text.slice(start, i);
  const has: string[] = [];
  while (i <= text.length) {
    const from = i;
    while (/[^\s=>"'/<]/.test(text[i] ?? "")) i++;
    if (i === from) {
      if (offset === i && /\s/.test(text[i - 1] ?? "")) return { cursor: { in: "attribute", from: i, tag, has: [...has, ...namesFrom(text, i)] } };
      if (text[i] === ">" || text[i] === "<") break;
      i++;
      continue;
    }
    const attribute = text.slice(from, i);
    if (offset <= i) return { cursor: { in: "attribute", from, tag, has: [...has, ...namesFrom(text, i)] } };
    has.push(attribute);
    const open = /^\s*=\s*(["'])/.exec(text.slice(i, i + 20));
    if (!open) continue;
    const value = i + open[0].length;
    const end = text.indexOf(open[1]!, value);
    if (offset >= value && (end < 0 || offset <= end)) return { cursor: { in: isBound(attribute) ? "expression" : "value", from: value, tag, attribute } };
    if (end < 0) return text.length;
    i = end + 1;
  }
  return offset <= i ? { cursor: undefined } : i;
}

/** Where the tag ends that begins at `from`. */
export function openingTag(text: string, from: number): number {
  const at = inTag(text, from + 1, Infinity);
  return Math.min(text.length, (typeof at === "number" ? at : from) + 1);
}

/** The attributes that come after this on the same tag. */
const namesFrom = (text: string, i: number): string[] => [.../^[^<>]*/.exec(text.slice(i))![0].replace(/"[^"]*"|'[^']*'/g, "").matchAll(/(?<=\s)[^\s=/]+/g)].map((m) => m[0]);

const after = (text: string, end: string, from: number) => {
  const i = text.indexOf(end, from);
  return i < 0 ? text.length : i + end.length;
};

/** The value that is being written at the end of an expression: `findings[0].sev` is `findings[]` and `sev`. */
export function pathAt(expression: string): { path: string; word: string } | undefined {
  // Not in a text, nor in the name of something in an object.
  if ((expression.replace(/\\./g, "").replace(/"[^"]*"|'[^']*'/g, "").match(/["'`]/) ?? []).length) return undefined;
  const [, before = "", word = ""] = /((?:[\w$]+(?:\[[^[\]]*\])?\??\.)*)([\w$]*)$/.exec(expression)!;
  if (!before && /[.\])]\s*$/.test(expression.slice(0, expression.length - word.length))) return undefined;
  return { path: clean(before).replace(/\.$/, ""), word };
}
const clean = (path: string) => path.replace(/\[[^\]]*\]/g, "[]").replaceAll("?.", ".");

/** The text that is open in an expression, such as the name of a word: t("cont */
export function textAt(expression: string): { call: string; from: number } | undefined {
  const m = /(?:^|[^\w$.])([\w$]+)\(\s*(["'])((?:(?!\2).)*)$/.exec(expression);
  return m ? { call: m[1]!, from: expression.length - m[3]!.length } : undefined;
}

/** What the names stand for that a template makes itself: `v-for="f in findings"` makes f one of findings[]. */
export function namesBefore(text: string, offset: number): Map<string, string> {
  const names = new Map<string, string>();
  const add = (name: string, list: string) => {
    // A part of a list, or a list in another order, still has the same in it.
    const same = list.trim().replace(/\.(?:slice|filter|sort|reverse|concat)\([\s\S]*$/, "");
    if (/^[\w$]+(?:\[[^\]]*\]|\??\.[\w$]+)*$/.test(same)) names.set(name, `${resolve(clean(same), names)}[]`);
  };
  const before = text.slice(0, offset);
  const LOOP = /v-for\s*=\s*(["'])\s*\(?\s*([\w$]+)[^"']*?\s+(?:in|of)\s+((?:(?!\1)[\s\S])*)\1|([\w$][\w$.?[\]]*)\.\w+\(\s*\(?\s*([\w$]+)\s*(?:,[^)]*)?\)?\s*=>|\w+\(\s*([\w$][\w$.?[\]]*)\s*,\s*\(?\s*([\w$]+)\s*(?:,[^)]*)?\)?\s*=>/g;
  for (const m of before.matchAll(LOOP)) {
    if (m[2]) add(m[2], m[3]!);
    else if (m[5]) add(m[5], m[4]!);
    else if (m[7]) add(m[7], m[6]!);
  }
  return names;
}

/** `f.severity` as `findings[].severity`. */
export function resolve(path: string, names: Map<string, string>): string {
  const [first = "", ...rest] = path.split(".");
  const [name, list] = first.endsWith("[]") ? [first.slice(0, -2), "[]"] : [first, ""];
  const stands = names.get(name);
  return stands ? [`${stands}${list}`, ...rest].join(".") : path;
}
