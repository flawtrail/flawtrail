import { bullets, headingsFrom, severityIn, severityNamed, underHeading, type FileFinding, type WrittenFinding } from "../finding-file";
import { append, nodeText, type DocNode, type Language } from "../document";
import { linesOf, nameOf, plainValue, sectionOf } from "../finding-markdown";
import { NARRATIVE_FIELDS, type NarrativeField } from "../security/finding";

// What the readers of other tools' exports share. A file can come from
// anywhere: a key can be missing, have another type or be called __proto__,
// so nothing is read but through these.

export interface ToolFinding extends FileFinding {
  /** Only of templates. "" and null when the tool doesn't say. */
  category: string;
  language: Language | null;
}

/** A project, a report or a library, as one of the tools exported it. */
export interface ToolFile {
  tool: "SysReptor" | "Ghostwriter";
  /** Templates are for the library, findings for an engagement. */
  kind: "findings" | "templates";
  /** What it was recognised as: "SysReptor project export". */
  label: string;
  /** The project or report it is of, or "". */
  name: string;
  findings: ToolFinding[];
  /** About the file, not about one finding. */
  notes: string[];
}

/** More than this in one file is somebody trying something. */
export const TOOL_FINDINGS_MAX = 2000;

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
/** A value of the object itself, never of its prototype. */
export const get = (o: unknown, key: string): unknown => (isObject(o) && Object.hasOwn(o, key) ? o[key] : undefined);
export const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const textOf = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
export const lineOf = (v: unknown, max = 300): string => textOf(v).slice(0, max * 4).replace(/\s+/g, " ").trim().slice(0, max);
/** "business_unit" → "Business unit" */
export const labelOf = (id: string): string => id.slice(0, 100).replace(/[_\s]+/g, " ").trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase());

/** What a design says about a field. Without a design, all there is to go by is its value. */
export interface Field {
  label?: string;
  type?: string;
  /** What a choice is called, by its value. */
  choices?: Map<string, string>;
  /** Of the items of a list. */
  items?: Field;
  /** Of the parts of an object. */
  parts?: Map<string, Field>;
}

const bold = (text: string): DocNode => ({ type: "text", text, marks: [{ type: "bold" }] });
/** A name and its value on one line, for what is too short for a heading. */
const fact = (label: string, value: DocNode[]): DocNode => ({ type: "paragraph", content: [bold(`${label}: `), ...value] });
const plain = (text: string): DocNode[] => [{ type: "text", text }];
const isShort = (blocks: DocNode[]) => blocks.length === 1 && blocks[0]!.type === "paragraph" && nodeText(blocks[0]).length < 200;

/** Lists and objects inside each other, this deep. Deeper is data, not text. */
const DEPTH_MAX = 5;

/** Whatever a field holds, under its name. `rich` reads a string the way the tool writes a field of that type. */
export function valueBlocks(label: string, v: unknown, rich: (s: string, type: string | undefined) => DocNode[], field: Field = {}, depth = 0): DocNode[] {
  const under = (blocks: DocNode[]) => (depth && blocks.length ? [{ type: "paragraph", content: [bold(label)] }, ...headingsFrom(4, blocks)] : underHeading(label, blocks));
  if (field.type === "user") return []; // An account over there.
  if (typeof v === "boolean") return [fact(label, plain(v ? "Yes" : "No"))];
  if (typeof v === "number") return Number.isFinite(v) ? [fact(label, plain(String(v)))] : [];
  if (typeof v === "string") {
    const blocks = v.trim() ? (field.choices ? [{ type: "paragraph", content: plain(field.choices.get(v) ?? v) }] : rich(v, field.type)) : [];
    return isShort(blocks) ? [fact(label, blocks[0]!.content!)] : under(blocks);
  }
  if (depth >= DEPTH_MAX) return v ? [fact(label, plain("…"))] : [];
  if (Array.isArray(v)) {
    const items = v.slice(0, 500);
    if (items.some((x) => typeof x === "object" && x)) return under(items.flatMap((x, i) => valueBlocks(`${i + 1}`, x, rich, field.items, depth + 1)));
    const lines = items.map((x) => (typeof x === "boolean" ? (x ? "Yes" : "No") : lineOf(field.items?.choices?.get(textOf(x)) ?? x, 500))).filter(Boolean);
    return lines.length ? under([bullets(lines)]) : [];
  }
  return isObject(v) ? under(Object.entries(v).slice(0, 200).flatMap(([key, x]) => valueBlocks(field.parts?.get(key)?.label || labelOf(key), x, rich, field.parts?.get(key), depth + 1))) : [];
}

/** Adds text to a part of the write-up. A second one keeps the name it had there. */
export function addText(w: WrittenFinding, key: NarrativeField, label: string, blocks: DocNode[]) {
  if (!blocks.length) return;
  const own = NARRATIVE_FIELDS.find((f) => f.key === key)!.label.toLowerCase();
  append(w.texts[key], (w.texts[key].length && nameOf(label) !== own ? underHeading(label, blocks) : headingsFrom(3, blocks)));
}

/**
 * Puts a field that is only a value (a number, a list of hosts) where its
 * name says it belongs. False when the name says nothing, or that place is
 * taken.
 */
export function addFact(w: WrittenFinding, name: string, value: string): boolean {
  const section = /^owasp\b/.test(nameOf(name)) ? "owasp" : sectionOf(name);
  const taken = (now: string | string[]) => now.length > 0;
  if (!value.trim()) return false;
  if (section === "cwe" && !taken(w.cwe)) w.cwe = [value];
  else if (section === "owasp" && !taken(w.owasp)) w.owasp = value;
  else if (section === "cvss" && !taken(w.cvss)) w.cvss = value;
  else if (section === "affected") append(w.affected, linesOf(value).map(plainValue));
  else if (section === "references") append(w.references, linesOf(value));
  else if (section === "tags") append(w.tags, value.split(/[,\n]/));
  else if (section === "system" && !taken(w.system)) w.system = lineOf(value, 100);
  else if ((section === "severity" || (/^(?:risk|risiko)$/.test(nameOf(name)) && value.length < 30 && severityIn(value))) && !w.severityText) {
    w.severityText = lineOf(value, 60);
    w.severity = severityNamed(value);
  } else return false;
  return true;
}

/** "a, b and c" */
export const joined = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? ""));
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
