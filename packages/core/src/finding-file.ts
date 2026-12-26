import { nodeText, walk, type DocNode } from "./document";
import { markdownToBlocks } from "./markdown";
import { OWASP_CATEGORIES } from "./security/catalog";
import { scoreCvss } from "./security/cvss";
import { NARRATIVE_FIELDS, type EvidenceKind, type NarrativeField } from "./security/finding";
import { cveLink, cweOf, normaliseCvss } from "./security/imports/util";
import { SEVERITIES, SEVERITY_META, severityFromScore, type Severity } from "./security/severity";
import { trimEndOf } from "./trim";

// What a finding from a file is, whichever format it was in. Every reader
// (finding-markdown.ts, finding-tools/) gathers what is written and lets
// `composeFinding` make of it what Flawtrail keeps, so that a score, a renamed
// severity or a picture means the same for all of them.

/** The most findings in one go. */
export const FINDING_FILES_MAX = 200;
/** The most templates in one go. They have less to them, and a library has many. */
export const TEMPLATE_FILES_MAX = 500;
/** Pieces of evidence for one finding. */
export const FILE_EVIDENCE_MAX = 50;
/** What a field of evidence holds. */
const EVIDENCE_TEXT_MAX = 65_536;
/** One part of a write-up. Longer than any that people write, and short enough to read in no time. */
export const FILE_TEXT_MAX = 300_000;

export interface FileEvidence {
  kind: EvidenceKind;
  caption: string;
  request: string;
  response: string;
  body: string;
  /** image and file: the path as it is written in the file, or a data: address. */
  file: string;
  internal: boolean;
}

export interface FileFinding extends Record<NarrativeField, DocNode | null> {
  title: string;
  severity: Severity;
  /** Canonical, or "". */
  cvssVector: string;
  cwe: string;
  owasp: string;
  affected: string[];
  references: string[];
  tags: string[];
  /** Key or name of the system, as written. */
  system: string;
  evidence: FileEvidence[];
  /** What the person should look at: values that were guessed or left out. */
  warnings: string[];
}

export const blankEvidence = (o: Partial<FileEvidence>): FileEvidence => ({ kind: "text", caption: "", request: "", response: "", body: "", file: "", internal: false, ...o });

/** Inline Markdown as the words it shows. */
export const words = (md: string) => (md.trim() ? nodeText(markdownToBlocks(`# ${md.slice(0, 10_000).replace(/\s+/g, " ").trim()}`, { full: true })[0]).replace(/\s+/g, " ").trim() : "");

// ---------------------------------------------------------------------------
// Severity

const SEVERITY_WORDS: Record<string, Severity> = {
  critical: "critical", high: "high", medium: "medium", moderate: "medium", low: "low", info: "info", informational: "info", information: "info", informative: "info", none: "info", note: "info",
  kritisk: "critical", høy: "high", middels: "medium", moderat: "medium", lav: "low", informasjon: "info",
};
/** A severity by its usual name, in English or Norwegian. */
export const severityWord = (word: string): Severity | null => (Object.hasOwn(SEVERITY_WORDS, word.toLowerCase()) ? SEVERITY_WORDS[word.toLowerCase()]! : null);
export const severityIn = (text: string): Severity | null => severityWord(/\p{L}+/u.exec(text)?.[0] ?? "");

/** Names organisations give their levels instead, and German, which many SysReptor reports are in. */
const RENAMED = new Map(
  (
    [
      ["critical", "very high|extreme|severe|urgent|emergency|blocker|p1|kritisch|sehr hoch"],
      ["high", "major|important|serious|significant|elevated|p2|hoch"],
      ["medium", "p3|mittel"],
      ["low", "minor|very low|limited|p4|niedrig|gering"],
      ["info", "negligible|advisory|observation|recommendation|best practice|hygiene|no risk|p5|hinweis"],
    ] as const
  ).flatMap(([severity, names]) => names.split("|").map((name) => [name, severity] as const)),
);

const said = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * What a severity by any other name comes closest to. `scale` has the names of
 * the organisation's own levels, the most severe first: an unknown one is then
 * as severe as its place among them.
 */
export function severityNamed(name: string, scale: string[] = []): Severity | null {
  const known = severityIn(name);
  if (known) return known;
  const at = scale.findIndex((s) => said(s) === said(name));
  if (at >= 0 && scale.length > 1) {
    const place = (s: string | undefined, otherwise: number) => (s ? SEVERITIES.indexOf(severityIn(s)!) : otherwise);
    const above = place(scale.slice(0, at).findLast(severityIn), 0);
    const below = place(scale.slice(at + 1).find(severityIn), SEVERITIES.length - 1);
    return SEVERITIES[Math.max(above, Math.min(below, Math.round((at / (scale.length - 1)) * (SEVERITIES.length - 1))))]!;
  }
  return RENAMED.get(said(name)) ?? null;
}

/** “Severe” was read as Critical: for the preview, when the name isn't one Flawtrail has. */
export const severityNote = (name: string, severity: Severity): string => (severityIn(name) && said(name) !== "moderate" ? "" : `“${name.trim().slice(0, 40)}” was read as ${SEVERITY_META[severity].label}.`);

// ---------------------------------------------------------------------------
// Text

/** Headings shifted together, so that the highest of them has this level. Below a section there is room for two. */
export function headingsFrom(level: number, blocks: DocNode[]): DocNode[] {
  const least = blocks.reduce((least, n) => (n.type === "heading" ? Math.min(least, Number(n.attrs?.level)) : least), 6);
  return blocks.map((n) => (n.type === "heading" ? { ...n, attrs: { ...n.attrs, level: Math.min(Number(n.attrs?.level) - least + level, 4) } } : n));
}

/** Text that has no place of its own, with the name it had. */
export const underHeading = (name: string, blocks: DocNode[]): DocNode[] => (blocks.length ? [{ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: name }] }, ...headingsFrom(4, blocks)] : []);

const paragraph = (text: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text }] });
export const bullets = (items: string[]): DocNode => ({ type: "bulletList", content: items.map((text) => ({ type: "listItem", content: [paragraph(text)] })) });

/** The part of a text that is kept, and whether that is all of it. */
export const cutText = (text: string): { text: string; whole: boolean } => (text.length <= FILE_TEXT_MAX ? { text, whole: true } : { text: `${text.slice(0, FILE_TEXT_MAX)}\n… the rest was left out`, whole: false });

export const tooLong = (name: string) => `${name} is longer than a finding can be, so its end was left out.`;

function readReferences(lines: string[]): { links: string[]; without: string[] } {
  const links = new Set<string>();
  const without: string[] = [];
  for (const line of lines) {
    const urls = [...line.matchAll(/<(https?:\/\/[^<>\s]+)>|\]\(\s*<?(https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+)|(https?:\/\/[^\s<>"\]]+)/gi)].map((m) => m[1] ?? m[2] ?? trimEndOf(m[3]!, ".,;:").replace(/\)$/, (end, _at, url: string) => (url.includes("(") ? end : "")));
    const cves = urls.length ? [] : (line.match(/\bCVE-\d{4}-\d{4,7}\b/gi) ?? []).map(cveLink);
    const found = [...urls, ...cves].flatMap((u) => (URL.canParse(u) && u.length <= 1000 ? [new URL(u).href] : []));
    if (found.length) for (const u of found) links.add(u);
    else if (words(line)) without.push(words(line));
  }
  return { links: [...links], without };
}

// ---------------------------------------------------------------------------
// The finding

/** A finding as a reader found it. */
export interface WrittenFinding {
  title: string;
  /** What the severity comes to, or null when there is none Flawtrail knows. */
  severity: Severity | null;
  /** The severity as it was written. */
  severityText: string;
  /** Vectors and scores, in any form. */
  cvss: string;
  cwe: string[];
  owasp: string;
  affected: string[];
  /** Links, or lines of Markdown with links in them. */
  references: string[];
  tags: string[];
  system: string;
  evidence: FileEvidence[];
  texts: Record<NarrativeField, DocNode[]>;
  /** What has no place of its own. It goes below the description. */
  others: DocNode[];
  warnings: string[];
}

export const blankWritten = (title: string): WrittenFinding => ({ title, severity: null, severityText: "", cvss: "", cwe: [], owasp: "", affected: [], references: [], tags: [], system: "", evidence: [], texts: { description: [], impact: [], steps: [], recommendation: [] }, others: [], warnings: [] });

export function composeFinding(w: WrittenFinding): FileFinding {
  const warnings: string[] = [];
  const vectorText = /(?:CVSS:\d\.\d\/)?AV:[A-Z](?:\/[A-Z]{1,3}:[A-Z]+)+/i.exec(w.cvss)?.[0].toUpperCase() ?? "";
  const cvssVector = normaliseCvss(vectorText && !vectorText.startsWith("CVSS:") ? `CVSS:${/\/AT:/.test(vectorText) ? "4.0" : "3.1"}/${vectorText}` : vectorText);
  const scored = /\b(10(?:\.0)?|\d(?:\.\d)?)\b/.exec(w.cvss.replace(/CVSS:?\s*v?\d\.\d\/?/gi, ""))?.[1];
  if (!cvssVector && w.cvss.trim()) warnings.push(vectorText ? "The CVSS vector isn't complete or valid, so it was left out." : "There is a CVSS score but no vector. Add the vector to keep the score.");

  const byScore = cvssVector ? severityFromScore(scoreCvss(cvssVector)?.score) : scored ? severityFromScore(Number(scored)) : null;
  const severity = w.severity ?? byScore;
  if (!severity) warnings.push(w.severityText ? `“${w.severityText.slice(0, 40)}” isn't a severity Flawtrail knows, so it is Medium for now.` : "No severity is given, so it is Medium for now.");

  // "A01_2021" is how a list of choices keeps it.
  const owaspText = w.owasp.toUpperCase().replace(/\b((?:A|API)\d{1,2})[_-](20\d\d)\b/g, "$1:$2");
  const owasp = OWASP_CATEGORIES.find((o) => owaspText.includes(o.id)) ?? OWASP_CATEGORIES.find((o) => owaspText.includes(o.name.toUpperCase()));
  if (owaspText && !owasp) warnings.push("The OWASP category isn't one Flawtrail knows, so it was left out.");

  const affected = [...new Set(w.affected.map((a) => a.trim().slice(0, 500)).filter(Boolean))];
  if (affected.length > 500) warnings.push(`Of ${affected.length} affected targets, the first 500 are kept.`);
  const { links, without } = readReferences(w.references);
  // They aren't links, or are too long for a target, so they go where they can be read.
  const long = w.affected.map((a) => a.trim()).filter((a) => a.length > 500);
  const others = [...w.others, ...(long.length ? underHeading("Affected", [bullets(long)]) : []), ...(without.length ? underHeading("References", [bullets(without)]) : [])];

  const evidence = w.evidence.map((e) => ({ ...e }));
  for (const e of evidence)
    for (const key of ["request", "response", "body"] as const)
      if (e[key].length > EVIDENCE_TEXT_MAX) {
        e[key] = `${e[key].slice(0, EVIDENCE_TEXT_MAX - 40)}\n… the rest was left out`;
        warnings.push(`“${e.caption || "Evidence"}” is longer than evidence can be, so its end was left out.`);
      }
  if (evidence.length > FILE_EVIDENCE_MAX) warnings.push(`Of ${evidence.length} pieces of evidence, the first ${FILE_EVIDENCE_MAX} are kept.`);

  const doc = (blocks: DocNode[]): DocNode | null => (blocks.length ? { type: "doc", content: blocks } : null);
  const docs = Object.fromEntries(NARRATIVE_FIELDS.map(({ key }) => [key, doc(key === "description" ? [...w.texts[key], ...others] : w.texts[key])])) as Record<NarrativeField, DocNode | null>;
  if (!Object.values(docs).some(Boolean) && !evidence.length) warnings.push("It has a title but no text.");
  return {
    title: w.title.slice(0, 300),
    severity: severity ?? "medium",
    cvssVector,
    cwe: cweOf(w.cwe),
    owasp: owasp?.id ?? "",
    affected: affected.slice(0, 500),
    references: links.slice(0, 50),
    tags: [...new Set(w.tags.map((t) => t.replace(/^#/, "").trim().slice(0, 40)).filter(Boolean))].slice(0, 30),
    system: w.system.slice(0, 100),
    evidence: evidence.slice(0, FILE_EVIDENCE_MAX),
    ...docs,
    warnings: [...warnings, ...w.warnings],
  };
}

// ---------------------------------------------------------------------------
// Pictures

export const figure = (src: string, o: { alt?: string; caption?: string; width?: number } = {}): DocNode => ({ type: "figure", attrs: { assetId: null, src, alt: o.alt ?? "", caption: o.caption ?? "", width: o.width ?? 100, align: "center" } });

/** The addresses of the pictures in a write-up. */
export function pictureFiles(f: Pick<FileFinding, NarrativeField>): string[] {
  const out: string[] = [];
  for (const { key } of NARRATIVE_FIELDS) walk(f[key], (n) => void (n.type === "figure" && n.attrs?.src && out.push(String(n.attrs.src))));
  return out;
}

/** A write-up with its pictures filled in: `asset` gives the upload for an address, or null to leave the picture out. */
export function placePictures(doc: DocNode | null, asset: (src: string) => string | null): DocNode | null {
  const place = (n: DocNode): DocNode[] => {
    if (n.type === "figure" && n.attrs?.src) {
      const src = String(n.attrs.src);
      const assetId = asset(src);
      if (assetId) return [{ ...n, attrs: { ...n.attrs, assetId, src: null } }];
      // Pictures on the web aren't fetched. Their address stays.
      return /^https?:\/\//i.test(src) ? [{ type: "paragraph", content: [{ type: "text", text: String(n.attrs.caption || src), marks: [{ type: "link", attrs: { href: src } }] }] }] : [];
    }
    if (!n.content?.length) return [n];
    const content = n.content.flatMap(place);
    // A cell stays, so that the columns after it do too.
    if (!content.length && /^table(?:Cell|Header)$/.test(n.type)) return [{ ...n, content: [{ type: "paragraph" }] }];
    return content.length ? [{ ...n, content }] : [];
  };
  const content = doc?.content?.flatMap(place) ?? [];
  return content.length ? { type: "doc", content } : null;
}
