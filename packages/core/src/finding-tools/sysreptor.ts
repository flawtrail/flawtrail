import { LANGUAGE_NAMES, append, type DocNode, type Language } from "../document";
import { blankEvidence, blankWritten, composeFinding, cutText, severityIn, severityNamed, severityNote, tooLong, type FileFinding, type WrittenFinding } from "../finding-file";
import { nameOf, readMarkdown, sectionOf } from "../finding-markdown";
import { NARRATIVE_KEYS, type NarrativeField } from "../security/finding";
import { addFact, addText, count, get, isObject, joined, labelOf, lineOf, listOf, textOf, valueBlocks, type Field, type Json, type ToolFile, type ToolFinding } from "./shared";

// SysReptor exports: one JSON object for every project or template, in a tar
// with their pictures. A finding there has the fields that a team gave its
// own design, so all but a few names are theirs: those we know go to their
// place, by the same names as in a Markdown file, and the others stay in the
// description under the label from the design. docs/IMPORTING.md says what
// comes along.

const FORMAT = /^(projects|findings|templates|projecttypes)\/v\d+$/;

/** The kind of export, or "" when it isn't one. */
export const sysreptorFormat = (json: unknown): string => FORMAT.exec(textOf(get(json, "format")))?.[1] ?? "";

// ---------------------------------------------------------------------------
// The design

function fieldOf(definition: unknown, depth = 0): Field {
  if (!isObject(definition) || depth > 5) return {};
  const choices = listOf(get(definition, "choices")).flatMap((c) => (textOf(get(c, "value")) ? [[textOf(get(c, "value")), lineOf(get(c, "label")) || textOf(get(c, "value"))] as const] : []));
  return {
    label: lineOf(get(definition, "label"), 100),
    type: textOf(get(definition, "type")),
    ...(choices.length ? { choices: new Map(choices) } : {}),
    items: fieldOf(get(definition, "items"), depth + 1),
    parts: fieldsOf(get(definition, "properties"), depth + 1),
  };
}

/** A list of fields, or in older exports an object by id, in the order of the design. */
function fieldsOf(definitions: unknown, depth = 0, order: unknown = null): Map<string, Field> {
  const all = Array.isArray(definitions) ? definitions.map((d) => [textOf(get(d, "id")), d] as const) : isObject(definitions) ? Object.entries(definitions) : [];
  const fields = new Map(all.filter(([id]) => id).map(([id, d]) => [id, fieldOf(d, depth)]));
  const first = listOf(order).map(textOf).filter((id) => fields.has(id));
  return first.length ? new Map([...first, ...fields.keys()].map((id) => [id, fields.get(id)!])) : fields;
}

// ---------------------------------------------------------------------------
// A finding

const PLACE = /\/(images|files|assets)\/name\/([^)\s"'?#]+)/;
const NARRATIVES = new Set<string>(NARRATIVE_KEYS);

interface Context {
  /** Whose pictures it uses, and the design's. */
  id: string;
  designId: string;
  fields: Map<string, Field>;
  notes: Set<string>;
}

/** "/images/name/login%20page.png" → "<id>-images/login page.png", where it is in the archive. */
function placeOf(address: string, c: Context): string {
  const [, folder, name] = PLACE.exec(address) ?? [];
  if (!folder) return address;
  let plain = name!;
  try {
    plain = decodeURIComponent(name!);
  } catch {
    // A name with a % in it.
  }
  return `${folder === "assets" ? c.designId : c.id}-${folder}/${plain}`;
}

function readMarkup(source: string, type: string | undefined, label: string, c: Context, w: WrittenFinding): DocNode[] {
  const { text, whole } = cutText(source);
  if (!whole) w.warnings.push(tooLong(label));
  // Only Markdown fields are Markdown. Without a design it isn't said which those are.
  if (type && type !== "markdown") return text.trim() ? [type === "json" ? { type: "codeBlock", attrs: { language: "json" }, content: [{ type: "text", text: text.trim() }] } : { type: "paragraph", content: lines(text) }] : [];
  // A linked file becomes evidence. The words of the link stay.
  for (const [, words, address] of text.matchAll(/(?<!!)\[([^[\]\n]{0,300})\]\(\s*(\/files\/name\/[^)\s"'?#]+)/g)) w.evidence.push(blankEvidence({ kind: "file", caption: words!.trim(), file: placeOf(address!, c) }));
  return readMarkdown(unmarked(text), (src) => placeOf(src, c));
}

/** Blocks of code can have marked passages: §§ is where one starts and ends. */
function unmarked(text: string): string {
  if (!text.includes("highlight-manual")) return text;
  let fence = "";
  let marks = false;
  return text
    .split("\n")
    .map((line) => {
      const [, mark, info = ""] = /^\s*(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
      if (mark && !fence) {
        fence = mark;
        marks = info.includes("highlight-manual");
      } else if (mark?.startsWith(fence) && !info.trim()) fence = "";
      else if (fence && marks) return line.replace(/§(?:<[^§]{1,200}>)?§/g, "");
      return line;
    })
    .join("\n");
}

const lines = (text: string): DocNode[] => text.trim().split(/\r?\n/).flatMap((l, i): DocNode[] => [...(i ? [{ type: "hardBreak" }] : []), ...(l ? [{ type: "text", text: l }] : [])]);

function readData(data: unknown, c: Context): FileFinding {
  const w = blankWritten(lineOf(get(data, "title")) || "Finding without a title");
  const known = isObject(data) ? data : {};
  // In the order of the design, then what the design no longer has.
  const ids = [...c.fields.keys(), ...Object.keys(known).filter((id) => !c.fields.has(id))].slice(0, 500);
  const value = (id: string) => get(known, id);

  const severity = value("severity");
  if (textOf(severity)) {
    const field = c.fields.get("severity");
    w.severityText = lineOf(field?.choices?.get(textOf(severity)) ?? severity, 60);
    const names = [...(field?.choices?.values() ?? [])];
    // Designs list their choices up or down.
    const ranks = names.flatMap((n) => severityIn(n) ?? []).map((s) => ["critical", "high", "medium", "low", "info"].indexOf(s));
    w.severity = severityNamed(textOf(severity)) ?? severityNamed(w.severityText, ranks.length > 1 ? (ranks[0]! > ranks.at(-1)! ? names.toReversed() : names) : []);
    if (w.severity) c.notes.add(severityNote(w.severityText, w.severity));
  }

  for (const id of ids) {
    const v = value(id);
    if (id === "title" || id === "severity" || v === undefined) continue;
    const field = c.fields.get(id) ?? {};
    const label = field.label || labelOf(id);
    const section = id === "short_recommendation" ? "recommendation" : sectionOf(id);
    if (id === "cvss" || field.type === "cvss") {
      // Older exports have the vector with its score. "n/a" and 0.0 are none.
      const vector = textOf(get(v, "vector")) || textOf(v);
      const score = Number(get(v, "score")) || 0;
      if (/^\s*(?:n\/?a|0(?:\.0)?)?\s*$/i.test(vector) && score <= 0) continue;
      if (id === "cvss" || !w.cvss) w.cvss = vector || score.toFixed(1);
      else append(w.others, valueBlocks(label, vector, () => [{ type: "paragraph", content: [{ type: "text", text: vector.slice(0, 200) }] }]));
      continue;
    }
    const said = Array.isArray(v) ? (v.some((x) => typeof x === "object" && x) ? "" : v.map((x) => field.items?.choices?.get(textOf(x)) ?? textOf(x)).join("\n")) : (field.choices?.get(textOf(v)) ?? textOf(v));
    // What a choice is called need not have its id in it.
    if (addFact(w, id, field.choices && textOf(v) !== said ? `${said} ${textOf(v)}` : said)) continue;
    // "High" is a rating of the impact, not a text about it.
    const isText = typeof v === "string" && !field.choices && !(v.length < 30 && severityIn(v));
    if (isText && section && NARRATIVES.has(section)) addText(w, section as NarrativeField, label, readMarkup(v, field.type, label, c, w));
    else append(w.others, valueBlocks(label, v, (s, type) => readMarkup(s, type, label, c, w), field));
  }
  return composeFinding(w);
}

// ---------------------------------------------------------------------------
// Projects and templates

export function readSysreptor(json: Json): ToolFile {
  const format = sysreptorFormat(json);
  const id = textOf(get(json, "id"));
  const design = get(json, "project_type");
  const c: Context = { id, designId: textOf(get(design, "id")), fields: fieldsOf(get(design, "finding_fields"), 0, get(design, "finding_field_order")), notes: new Set() };
  const file = (o: Partial<ToolFile>): ToolFile => ({ tool: "SysReptor", kind: "findings", label: "SysReptor project export", name: lineOf(get(json, "name"), 200), findings: [], ...o, notes: [...c.notes, ...(o.notes ?? [])].filter(Boolean) });

  if (format === "templates") {
    const read = readTemplate(json, c);
    return file({ kind: "templates", label: "SysReptor finding templates", name: "", findings: read });
  }
  if (format === "projecttypes") return file({ label: "SysReptor design", notes: ["A design says how a report looks and has no findings."] });

  const order = (f: unknown) => (typeof get(f, "order") === "number" ? (get(f, "order") as number) : 0);
  const findings = listOf(get(json, "findings")).filter(isObject).toSorted((a, b) => order(a) - order(b)).map((f) => ({ ...readData(get(f, "data"), c), category: "", language: null }));
  const left = [
    ...(Object.values(isObject(get(json, "report_data")) ? (get(json, "report_data") as Json) : {}).some((v) => typeof v === "string" && v.trim()) ? ["the rest of the report"] : []),
    ...(["notes", "comments"] as const).flatMap((key) => (listOf(get(json, key)).length ? [count(listOf(get(json, key)).length, key.slice(0, -1))] : [])),
  ];
  return file({ label: format === "findings" ? "SysReptor findings export" : "SysReptor project export", findings, notes: left.length ? [`Only findings are imported. Left out: ${joined(left)}.`] : [] });
}

/** "nb-NO" → "nb" */
const LANGUAGE = new Map<string, Language>([["en", "en"], ["nb", "nb"], ["no", "nb"]]);
const languageOf = (code: string): Language | null => LANGUAGE.get(code.toLowerCase().split(/[-_]/)[0]!) ?? null;

/** Each translation in a language that templates have here, or else the main one. */
function readTemplate(json: Json, c: Context): ToolFinding[] {
  const translations = listOf(get(json, "translations")).filter(isObject);
  // The first version had one language, in the template itself.
  const all = translations.length ? translations : [json];
  const main = all.find((t) => get(t, "is_main") === true) ?? all[0]!;
  const ours = all.filter((t) => languageOf(textOf(get(t, "language"))));
  const others = ours.length ? all.filter((t) => !ours.includes(t)).map((t) => lineOf(get(t, "language"), 20)).filter(Boolean) : [];
  for (const code of others) c.notes.add(`Templates here are in English or Norwegian, so translations in ${code} are left out.`);
  const tags = listOf(get(json, "tags")).map((t) => lineOf(t, 40));
  return (ours.length ? ours : [main]).map((t) => {
    const own = isObject(get(t, "data")) ? (get(t, "data") as Json) : {};
    const from = isObject(get(main, "data")) ? (get(main, "data") as Json) : {};
    const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
    // What a translation doesn't have, it takes from the main one.
    const inherited = t === main ? [] : Object.entries(from).filter(([id, v]) => !empty(v) && empty(get(own, id)));
    const f = readData(Object.fromEntries([...Object.entries(own).filter(([, v]) => !empty(v)), ...inherited]), c);
    const code = lineOf(get(t, "language"), 20);
    const language = languageOf(code);
    const texts = inherited.filter(([id, v]) => typeof v === "string" && (id === "title" || NARRATIVES.has(sectionOf(id) ?? ""))).map(([id]) => labelOf(id).toLowerCase());
    return {
      ...f,
      tags: [...new Set([...f.tags, ...tags])].filter(Boolean).slice(0, 30),
      category: "",
      language: language ?? "en",
      warnings: [
        ...f.warnings,
        ...(texts.length ? [`Not translated in SysReptor, so taken from the main language: ${joined(texts)}.`] : []),
        ...(code && !language ? [`It is in a language templates can't have here (${code}), so it is filed under ${LANGUAGE_NAMES.en}.`] : []),
        ...(get(t, "status") === "deprecated" ? ["It was marked as deprecated in SysReptor."] : []),
      ],
    };
  });
}
