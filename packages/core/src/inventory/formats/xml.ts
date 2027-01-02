import { decodeEntities } from "../../security/imports/html";
import { FILE_LIMITS, FileError, type Reader } from "./types";

// XML in pieces, for files that are too large to have in memory as a tree: one host at a time comes out whole, and
// is forgotten afterwards. Entities can't be declared, so nothing outside the file is read and nothing grows.

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

export interface XmlEvents {
  /** An element begins that isn't inside a whole one: its attributes are known, what is in it comes next. */
  open?(name: string, attrs: Record<string, string>): void;
  /** One of the elements that were asked for, with everything in it. */
  whole(node: XmlNode): void;
}

/** In one of the elements that come out whole. A host with all its ports listed one by one has some 200,000. */
const MOST_NODES = 500_000;

export class XmlReader implements Reader {
  /** Whether it ended as XML should. */
  complete = false;
  private rest = "";
  private readonly open: string[] = [];
  /** From the element that was asked for down to the one we are in. */
  private readonly inside: XmlNode[] = [];
  private nodes = 0;

  constructor(
    private readonly wanted: ReadonlySet<string>,
    private readonly on: XmlEvents,
  ) {}

  feed(piece: string): void {
    const text = this.rest + piece;
    let at = 0;
    for (;;) {
      const lt = text.indexOf("<", at);
      if (lt < 0) break;
      if (lt > at) this.words(text.slice(at, lt), true);
      const next = this.markup(text, lt);
      at = next < 0 ? lt : next;
      if (next < 0) break;
    }
    // What stands after the last tag waits for more: an entity can be cut in two.
    this.rest = text.slice(at);
    if (this.rest.length > (/^<!(?:--|\[CDATA)/.test(this.rest) ? FILE_LIMITS.piece : FILE_LIMITS.tag)) throw new FileError("broken");
  }

  end(): void {
    this.complete = !this.open.length && !this.rest.trim();
    this.rest = "";
  }

  private words(text: string, decode: boolean): void {
    const node = this.inside.at(-1);
    if (node) node.text += decode ? decodeEntities(text) : text;
  }

  /** Reads what begins with this <. Gives where it ends, or -1 when that isn't here yet. */
  private markup(text: string, lt: number): number {
    const second = text.charCodeAt(lt + 1);
    if (Number.isNaN(second)) return -1;
    if (second === 33 /* ! */) return this.special(text, lt);
    const end = second === 63 /* ? */ ? text.indexOf("?>", lt) : tagEnd(text, lt + 1);
    if (end < 0) return -1;
    if (second === 63) return end + 2;
    if (second === 47 /* / */) {
      this.close(text.slice(lt + 2, end).trim());
      return end + 1;
    }
    const empty = text.charCodeAt(end - 1) === 47;
    this.begin(text.slice(lt + 1, empty ? end - 1 : end), empty);
    return end + 1;
  }

  private special(text: string, lt: number): number {
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      return end < 0 ? -1 : end + 3;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      if (end < 0) return -1;
      this.words(text.slice(lt + 9, end), false);
      return end + 3;
    }
    if (text.length < lt + 9) return -1;
    if (text.slice(lt, lt + 9).toUpperCase() !== "<!DOCTYPE") throw new FileError("broken");
    let depth = 0;
    let quote = "";
    for (let i = lt + 9; i < text.length; i++) {
      const c = text[i]!;
      if (quote) quote = c === quote ? "" : quote;
      else if (c === '"' || c === "'") quote = c;
      else if (c === "[") depth++;
      else if (c === "]") depth--;
      else if (c === ">" && depth <= 0) {
        if (/<!ENTITY/i.test(text.slice(lt, i))) throw new FileError("entities");
        return i + 1;
      }
    }
    return -1;
  }

  private begin(tag: string, empty: boolean): void {
    const [, name = "", rest = ""] = /^([^\s"'=<>/]+)([\s\S]*)$/.exec(tag) ?? [];
    if (!name || this.open.length >= FILE_LIMITS.depth) throw new FileError("broken");
    const attrs = attributes(rest);
    const parent = this.inside.at(-1);
    if (!parent && !this.wanted.has(name)) {
      this.on.open?.(name, attrs);
      if (!empty) this.open.push(name);
      return;
    }
    if (++this.nodes > MOST_NODES) throw new FileError("broken");
    const node: XmlNode = { name, attrs, children: [], text: "" };
    parent?.children.push(node);
    if (!empty) {
      this.open.push(name);
      this.inside.push(node);
    } else if (!parent) this.on.whole(node);
  }

  private close(name: string): void {
    if (this.open.pop() !== name) throw new FileError("broken");
    const node = this.inside.pop();
    if (node && !this.inside.length) {
      this.nodes = 0;
      this.on.whole(node);
    }
  }
}

/** Where a tag ends: a > in quotes doesn't count. */
function tagEnd(text: string, from: number): number {
  let quote = 0;
  for (let i = from; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (quote) {
      if (c === quote) quote = 0;
    } else if (c === 34 || c === 39) quote = c;
    else if (c === 62) return i;
  }
  return -1;
}

/** One after the other, without looking back: a tag can be as long as whoever wrote it wanted. */
function attributes(text: string): Record<string, string> {
  // Without a prototype, so that __proto__ is a name like any other.
  const out = Object.create(null) as Record<string, string>;
  const space = (i: number) => {
    while (i < text.length && text.charCodeAt(i) <= 32) i++;
    return i;
  };
  for (let i = space(0); i < text.length; i = space(i)) {
    const equals = text.indexOf("=", i);
    const open = space(equals + 1);
    const quote = text[open];
    const close = equals < 0 || (quote !== '"' && quote !== "'") ? -1 : text.indexOf(quote, open + 1);
    if (close < 0) throw new FileError("broken");
    out[text.slice(i, equals).trimEnd()] = decodeEntities(text.slice(open + 1, close));
    i = close + 1;
  }
  return out;
}

export const child = (node: XmlNode | undefined, name: string): XmlNode | undefined => node?.children.find((c) => c.name === name);
export const children = (node: XmlNode | undefined, name: string): XmlNode[] => node?.children.filter((c) => c.name === name) ?? [];
export const textIn = (node: XmlNode | undefined, name: string): string => child(node, name)?.text.trim() ?? "";
