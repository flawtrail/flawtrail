import { XMLParser, XMLValidator } from "fast-xml-parser";
import { decodeEntities } from "./html";
import { ImportError } from "./types";

// XML from uploaded files. Entity declarations are refused outright and the
// parser never expands entities (processEntities: false), so neither external
// entities (XXE) nor nested internal ones ("billion laughs") can do anything;
// we decode the five predefined entities and numeric references ourselves.
// Burp's export carries an internal DTD of ELEMENT/ATTLIST declarations,
// which is harmless and simply removed before parsing.

export type XmlValue = string | XmlObject | XmlValue[];
export interface XmlObject {
  [key: string]: XmlValue;
}

const PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  cdataPropName: "#cdata",
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
});

interface Prolog {
  /** Index where the root element starts (-1 when there is none). */
  rootAt: number;
  rootName: string;
  doctype: { start: number; end: number; body: string } | null;
}

/** Walk the prolog (declaration, comments, DOCTYPE) up to the root element. */
export function readProlog(text: string): Prolog {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let doctype: Prolog["doctype"] = null;
  const n = text.length;
  for (;;) {
    while (i < n && /\s/.test(text[i]!)) i++;
    if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i);
      if (end < 0) return { rootAt: -1, rootName: "", doctype };
      i = end + 2;
    } else if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i);
      if (end < 0) return { rootAt: -1, rootName: "", doctype };
      i = end + 3;
    } else if (text.slice(i, i + 9).toUpperCase() === "<!DOCTYPE") {
      const start = i;
      let depth = 0;
      let quote = "";
      for (i += 9; i < n; i++) {
        const c = text[i]!;
        if (quote) {
          if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
      }
      if (i >= n) return { rootAt: -1, rootName: "", doctype };
      doctype = { start, end: i + 1, body: text.slice(start, i + 1) };
      i++;
    } else break;
  }
  const m = /^<([A-Za-z_][\w.:-]*)/.exec(text.slice(i, i + 200));
  return m ? { rootAt: i, rootName: m[1]!, doctype } : { rootAt: -1, rootName: "", doctype };
}

/** Parse uploaded XML safely. Throws ImportError with a readable message. */
export function parseXml(text: string, what: string): { root: string; doc: XmlObject } {
  const prolog = readProlog(text);
  if (prolog.rootAt < 0) throw new ImportError(`This doesn't look like ${what}: it isn't XML.`);
  if (prolog.doctype && /<!ENTITY/i.test(prolog.doctype.body)) {
    throw new ImportError(`This file declares XML entities, which aren't accepted for security reasons. Export it again from the tool without editing it.`);
  }
  const body = text.slice(prolog.rootAt);
  const valid = XMLValidator.validate(body);
  if (valid !== true) throw new ImportError(`This ${what} isn't valid XML (line ${valid.err.line}: ${valid.err.msg})`);
  let doc: XmlObject;
  try {
    doc = PARSER.parse(body) as XmlObject;
  } catch {
    throw new ImportError(`This ${what} isn't valid XML.`);
  }
  return { root: prolog.rootName, doc };
}

/** Wrap a single child or nothing as a list. */
export function arr<T = XmlValue>(v: unknown): T[] {
  if (v === undefined || v === null || v === "") return [];
  return (Array.isArray(v) ? v : [v]) as T[];
}

export function obj(v: unknown): XmlObject {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as XmlObject) : {};
}

/** Text content: element text is XML-decoded, CDATA is taken as written. */
export function textOf(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return decodeEntities(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(textOf).join("");
  if (typeof v === "object") {
    const o = v as XmlObject;
    let s = "";
    if ("#text" in o) s += textOf(o["#text"]);
    if ("#cdata" in o) s += arr(o["#cdata"]).map((c) => (typeof c === "string" ? c : textOf(c))).join("");
    return s;
  }
  return "";
}

export function attr(v: unknown, name: string): string {
  const raw = obj(v)[`@_${name}`];
  return typeof raw === "string" ? decodeEntities(raw) : "";
}
