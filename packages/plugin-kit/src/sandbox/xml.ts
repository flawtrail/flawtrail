import { XMLParser, XMLValidator } from "fast-xml-parser";

// XML for plugins, parsed outside the sandbox because that is ten times as
// fast. Files that declare entities are refused and nothing is ever expanded
// beyond the five standard entities and character numbers, so neither
// external entities nor "billion laughs" can do anything.

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  // Always a list, so code that works for two hosts also works for one.
  isArray: (_name, _path, _leaf, isAttribute) => !isAttribute,
  tagValueProcessor: (_name, value) => decode(value),
  attributeValueProcessor: (_name, value) => decode(value),
});

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (whole, hex?: string, dec?: string, name?: string) => {
    if (name) return NAMED[name.toLowerCase()]!;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

export function parseXml(text: string): unknown {
  const root = text.search(/<[A-Za-z_]/);
  if (root < 0) throw new Error("This isn't XML.");
  const prolog = text.slice(0, root);
  if (/<!ENTITY/i.test(prolog)) throw new Error("This file declares XML entities, which aren't accepted.");
  const body = text.slice(root);
  const valid = XMLValidator.validate(body);
  if (valid !== true) throw new Error(`This isn't valid XML (line ${valid.err.line}: ${valid.err.msg}).`);
  return parser.parse(body);
}
