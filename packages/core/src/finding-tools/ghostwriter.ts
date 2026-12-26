import { append, docPlainText, nodeText, type DocNode } from "../document";
import { blankEvidence, blankWritten, composeFinding, cutText, figure, severityNamed, severityNote, tooLong, type FileFinding, type WrittenFinding } from "../finding-file";
import { LOOKS_HTML, htmlToDoc, htmlToText, textToDoc } from "../security/imports/html";
import { readCsv } from "./csv";
import { TOOL_FINDINGS_MAX, addFact, addText, count, get, isObject, joined, labelOf, lineOf, listOf, textOf, valueBlocks, type Json, type ToolFile } from "./shared";

// Ghostwriter's exports: the JSON of a report, and the finding library as CSV.
// Texts there are HTML (older ones plain) and point at evidence by its name:
// {{.Login page}}, or an element with its number. The HTML becomes our own
// document, never markup. docs/IMPORTING.md says what comes along.

/** A report says nothing about where it comes from, so it is known by its shape. */
export const isGhostwriterReport = (json: unknown): json is Json => Array.isArray(get(json, "findings")) && (isObject(get(json, "project")) || isObject(get(json, "client")));

interface Evidence {
  /** Where the file is, as the report says. */
  path: string;
  name: string;
  caption: string;
}

interface Context {
  /** By name in lower case, and by number. */
  evidence: Map<string, Evidence>;
  /** Evidence that is text, such as the output of a tool. */
  textFile: (path: string) => string | undefined;
  used: Set<Evidence>;
  client: string;
  /** The organisation's severities, the most severe first. */
  scale: string[];
  template: boolean;
  notes: Set<string>;
  /** Words that Ghostwriter would have filled in. */
  open: Set<string>;
}

// ---------------------------------------------------------------------------
// Text

const TEXT_FILE = /\.(?:txt|md|log)$/i;
/** As much of a tool's output as is worth reading in a text. */
const OUTPUT_MAX = 60_000;
/** {{.Login page}}, {{.caption Login page}} and {{.ref Login page}} */
const MARK = /\{\{\s*\.(ref\b|caption\b)?([^{}<>]{0,300})\}\}/g;
const FILLED_IN = /\{\{\s*(?:\.(?:client|project_\w{1,40})|(?:client|project|report)\.[\w.]{1,60})\s*\}\}/g;
const key = (name: string) => name.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim().toLowerCase();

function show(e: Evidence, c: Context, w: WrittenFinding): DocNode[] {
  c.used.add(e);
  const text = TEXT_FILE.test(e.path) ? c.textFile(e.path)?.replace(/\r\n?/g, "\n").replace(/\0/g, "").trimEnd() : undefined;
  if (text === undefined) return [figure(e.path, { alt: e.name, caption: e.caption || e.name })];
  if (text.length > OUTPUT_MAX) w.warnings.push(`“${e.name}” is longer than fits in a text, so its end was left out.`);
  return [
    ...(text ? [{ type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: text.length > OUTPUT_MAX ? `${text.slice(0, OUTPUT_MAX)}\n… the rest was left out` : text }] }] : []),
    { type: "paragraph", content: [{ type: "text", text: e.caption || e.name, marks: [{ type: "italic" }] }] },
  ];
}

/** A text of Ghostwriter's as blocks, with its evidence in place. */
function richText(source: unknown, label: string, c: Context, w: WrittenFinding): DocNode[] {
  const { text, whole } = cutText(textOf(source).trim());
  if (!text) return [];
  if (!whole) w.warnings.push(tooLong(label));
  const html = LOOKS_HTML.test(text);
  const shown: Evidence[] = [];
  const marked = text.replace(MARK, (all: string, word: string | undefined, rest: string, at: number) => {
    const name = rest.trim();
    if (word === "ref") return `“${c.evidence.get(key(name))?.caption || name}”`;
    // The caption itself is what follows. Without that, its name is all there is.
    if (word === "caption") return /^\s*[^\s<]/.test(text.slice(at + all.length, at + all.length + 200)) ? "" : name;
    if (key(name) === "client" && c.client) return html ? c.client.replace(/&/g, "&amp;").replace(/</g, "&lt;") : c.client;
    const e = c.evidence.get(key(name));
    return e ? `<img data-shown="${shown.push(e) - 1}">` : all;
  });
  for (const [found] of marked.matchAll(FILLED_IN)) if (c.open.size < 5) c.open.add(found.replace(/\s+/g, " "));

  if (!html) {
    return marked.split(/<img data-shown="(\d+)">/).flatMap((part, i) => {
      if (i % 2) return shown[Number(part)] ? show(shown[Number(part)]!, c, w) : [];
      return part.trim() ? textToDoc(part).content! : [];
    });
  }
  const doc = htmlToDoc(marked, {
    full: true,
    own: ({ attrs, text: words }) => {
      const has = (name: string) => Object.hasOwn(attrs, name);
      if (has("data-shown") && shown[Number(attrs["data-shown"])]) return show(shown[Number(attrs["data-shown"])]!, c, w);
      const number = attrs["data-evidence-id"] ?? attrs["data-gw-evidence"];
      if (number !== undefined) {
        const e = c.evidence.get(`#${number.trim()}`);
        if (e) return show(e, c, w);
        w.warnings.push("The text points at evidence that isn't in the file.");
        return words();
      }
      if (has("data-gw-ref")) return `“${words().trim() || c.evidence.get(key(attrs["data-gw-ref"]!))?.caption || attrs["data-gw-ref"]}”`;
      if (/(?:^|\s)footnote(?:\s|$)/.test(attrs.class ?? "")) return ` (${words().trim()})`;
      return undefined;
    },
  });
  // An empty text is one empty paragraph.
  return doc.content!.filter((n) => n.type !== "paragraph" || n.content?.length);
}

/** The lines of a list of references, a link as its address. */
function linesIn(n: DocNode): string[] {
  if (n.content?.every((x) => x.type !== "text" && x.type !== "hardBreak")) return n.content.flatMap(linesIn);
  const address = (x: DocNode) => x.marks?.find((m) => m.type === "link")?.attrs?.href as string | undefined;
  return (n.content ?? []).map((x) => (address(x) ? `<${address(x)}>` : nodeText(x))).join("").split("\n");
}

// ---------------------------------------------------------------------------
// A finding, the same in a report and in the library

function readFinding(f: Json, c: Context): FileFinding {
  const w = blankWritten(lineOf(get(f, "title")) || "Finding without a title");
  w.severityText = lineOf(get(f, "severity"), 60);
  w.severity = severityNamed(w.severityText, c.scale);
  if (w.severity) c.notes.add(severityNote(w.severityText, w.severity));
  const score = Number(textOf(get(f, "cvss_score"))) || 0;
  // 0.0 is what it has when nobody scored it.
  w.cvss = `${lineOf(get(f, "cvss_vector"))} ${score > 0 && score <= 10 ? score.toFixed(1) : ""}`.trim();
  const tags = get(f, "tags");
  w.tags = [...(Array.isArray(tags) ? tags.map(textOf) : textOf(tags).split(",")), lineOf(get(f, "finding_type")).toLowerCase()];

  const text = (id: string) => richText(get(f, id), labelOf(id), c, w);
  addText(w, "description", "Description", text("description"));
  addText(w, "impact", "Impact", text("impact"));
  addText(w, "steps", "Replication steps", text("replication_steps"));
  const mitigation = text("mitigation");
  addText(w, "recommendation", "Mitigation", mitigation.length ? mitigation : text("recommendation"));
  const affected = textOf(get(f, "affected_entities")).slice(0, 1_000_000);
  addFact(w, "affected", LOOKS_HTML.test(affected) ? htmlToText(affected) : affected);
  w.references = text("references").flatMap(linesIn);
  for (const id of ["host_detection_techniques", "network_detection_techniques"]) append(w.others, valueBlocks(labelOf(id), get(f, id), (s) => richText(s, labelOf(id), c, w)));

  // Advice to the testers on how to use the finding. It isn't for who has to fix it.
  const guidance = text("finding_guidance");
  if (guidance.length && c.template) append(w.others, valueBlocks("Finding guidance", get(f, "finding_guidance"), () => guidance));
  else if (guidance.length) w.evidence.push(blankEvidence({ kind: "note", caption: "Finding guidance", body: docPlainText({ type: "doc", content: guidance }), internal: true }));

  let extra = get(f, "extra_fields");
  if (typeof extra === "string") {
    try {
      extra = JSON.parse(extra);
    } catch {
      // Not what it should be, so it stays as it is written.
    }
  }
  if (isObject(extra)) {
    for (const [id, v] of Object.entries(extra).slice(0, 200)) if (!addFact(w, id, Array.isArray(v) ? v.map(textOf).join("\n") : LOOKS_HTML.test(textOf(v)) ? "" : textOf(v))) append(w.others, valueBlocks(labelOf(id), v, (s) => richText(s, labelOf(id), c, w)));
  } else if (extra) append(w.others, valueBlocks("Extra fields", extra, (s) => richText(s, "Extra fields", c, w)));
  return composeFinding({ ...w, warnings: [...new Set(w.warnings)] });
}

const contextOf = (o: Partial<Context>): Context => ({ evidence: new Map(), textFile: () => undefined, used: new Set(), client: "", scale: [], template: false, notes: new Set(), open: new Set(), ...o });
const openNote = (c: Context) => (c.open.size ? [`Ghostwriter fills in ${joined([...c.open])}. Here that stays as it is written, so put the words there yourself.`] : []);

// ---------------------------------------------------------------------------
// The files

export function readGhostwriter(json: Json, textFile: Context["textFile"] = () => undefined): ToolFile {
  const all = listOf(get(json, "evidence")).filter(isObject).slice(0, 5000).map((e) => ({ id: textOf(get(e, "id")), path: textOf(get(e, "path")) || textOf(get(e, "document")), name: lineOf(get(e, "friendly_name")), caption: lineOf(get(e, "caption")) })).filter((e) => e.path);
  const evidence = new Map<string, Evidence>();
  for (const { id, ...e } of all) {
    if (id) evidence.set(`#${id}`, e);
    if (e.name && !evidence.has(key(e.name))) evidence.set(key(e.name), e);
  }
  const weight = (s: unknown) => Number(textOf(get(s, "weight"))) || 0;
  const c = contextOf({
    evidence,
    textFile,
    client: lineOf(get(get(json, "client"), "short_name")) || lineOf(get(get(json, "client"), "name")),
    scale: listOf(get(json, "severities")).slice(0, 20).toSorted((a, b) => weight(a) - weight(b)).map((s) => lineOf(isObject(s) ? get(s, "severity") : s, 60)).filter(Boolean),
  });
  const findings = listOf(get(json, "findings")).filter(isObject).map((f) => ({ ...readFinding(f, c), category: "", language: null }));
  const unused = [...new Set(evidence.values())].filter((e) => !c.used.has(e)).map((e) => e.name || e.path.split("/").pop()!);
  const observations = listOf(get(json, "observations")).map((o) => lineOf(get(o, "title"), 100)).filter(Boolean);
  const some = (names: string[]) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`;
  return {
    tool: "Ghostwriter",
    kind: "findings",
    label: "Ghostwriter report",
    name: lineOf(get(json, "title"), 200) || lineOf(get(get(json, "project"), "name"), 200),
    findings,
    notes: [
      ...[...c.notes].filter(Boolean),
      ...(observations.length ? [`Only findings are imported. Left out: ${count(observations.length, "observation")} (${some(observations)}).`] : []),
      ...(unused.length ? [`No finding shows this evidence, so it is left out: ${some(unused)}.`] : []),
      ...openNote(c),
    ],
  };
}

const COLUMNS = ["severity", "mitigation", "replication_steps", "finding_type", "finding_guidance", "host_detection_techniques", "network_detection_techniques", "cvss_vector"];

/** The finding library, or null when the table is something else. */
export function readGhostwriterLibrary(csv: string): ToolFile | null {
  const [head = [], ...rows] = readCsv(csv, TOOL_FINDINGS_MAX + 1);
  const names = head.map((h) => h.trim().toLowerCase());
  if (!names.includes("title") || COLUMNS.filter((n) => names.includes(n)).length < 3) return null;
  const c = contextOf({ template: true });
  const findings = rows.map((row) => {
    const f = Object.fromEntries(names.map((name, i) => [name, row[i] ?? ""]));
    // Its kind is the category here, so it needn't be a tag as well.
    return { ...readFinding({ ...f, finding_type: "" }, c), category: lineOf(f.finding_type, 60), language: null };
  });
  return { tool: "Ghostwriter", kind: "templates", label: "Ghostwriter finding library", name: "", findings, notes: [...[...c.notes].filter(Boolean), ...openNote(c)] };
}
