import { scoreCvss } from "../cvss";
import { fingerprint } from "../finding";
import { rank, type Severity } from "../severity";
import { IMPORT_LIMITS, type ImportConfidence, type ImportEvidence, type ImportedIssue, type ImportOptions, type ImportResult } from "./types";
import type { DocNode } from "../../document";
import { trimEndOf } from "../../trim";

/** Cut a long field, saying how much was left out. */
export function clip(s: string, max: number = IMPORT_LIMITS.maxField): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max)}\n… truncated (${(s.length - max).toLocaleString("en")} more characters)`;
}

export function oneLine(s: string, max = 300): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * A scoreable CVSS base vector, or "". 3.0 vectors are relabelled 3.1: the
 * base metrics and their values are identical, only the rounding rule was
 * tightened, so the score can differ by at most 0.1. 2.0 vectors are dropped.
 */
export function normaliseCvss(vector: unknown): string {
  const v = String(vector ?? "").trim();
  if (!v) return "";
  const relabelled = v.startsWith("CVSS:3.0/") ? `CVSS:3.1/${v.slice(9)}` : v;
  // Keep only the base metrics (temporal/environmental parts are scanner-specific).
  return scoreCvss(relabelled)?.vector ?? "";
}

/** First CWE number in whatever shape the tool gives it: "CWE-79", "cwe-79", 79, ["cwe-79"], "external/cwe/cwe-079". */
export function cweOf(v: unknown): string {
  for (const x of Array.isArray(v) ? v : [v]) {
    const s = String(x ?? "").trim();
    if (!s || s.startsWith("-")) continue;
    const m = /cwe[-_/: ]?0*(\d{1,6})(?!\d)/i.exec(s) ?? /^0*(\d{1,6})$/.exec(s);
    if (m && Number(m[1]) > 0) return String(Number(m[1]));
  }
  return "";
}

export function cveLink(id: string): string {
  return `https://www.cve.org/CVERecord?id=${encodeURIComponent(id.toUpperCase())}`;
}

export function hrefs(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) out.push(m[1]!);
  for (const m of html.replace(/href\s*=\s*["'][^"']+["']/gi, "").matchAll(/https?:\/\/[^\s<>"']+/gi)) out.push(m[0]);
  return out;
}

export function cleanRefs(list: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const r = trimEndOf(String(raw ?? "").trim(), ".,;)");
    if (!r || r.length > 2000 || /^(javascript|data|vbscript):/i.test(r)) continue;
    if (seen.has(r)) continue;
    seen.add(r);
    out.push(r);
    if (out.length >= IMPORT_LIMITS.maxReferences) break;
  }
  return out;
}

/** Bytes of an HTTP message as text; a binary body is replaced by a note with its size. */
export function httpText(bytes: Uint8Array): string {
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let split = -1;
  let sep = 0;
  for (let k = 0; k < bytes.length - 1; k++) {
    if (bytes[k] === 10 && bytes[k + 1] === 10) {
      split = k;
      sep = 2;
      break;
    }
    if (bytes[k] === 13 && bytes[k + 1] === 10 && bytes[k + 2] === 13 && bytes[k + 3] === 10) {
      split = k;
      sep = 4;
      break;
    }
  }
  if (split < 0) return decoder.decode(bytes);
  const body = bytes.subarray(split + sep);
  const sample = body.subarray(0, 4000);
  const text = decoder.decode(sample);
  let odd = 0;
  for (let k = 0; k < text.length; k++) {
    const c = text.charCodeAt(k);
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) odd++;
  }
  if (sample.length && odd / text.length > 0.1) {
    return `${decoder.decode(bytes.subarray(0, split + sep))}[binary body, ${body.length.toLocaleString("en")} bytes]`;
  }
  return decoder.decode(bytes);
}

export function base64Text(b64: string): string {
  try {
    const bin = atob(b64.replace(/\s+/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return httpText(bytes);
  } catch {
    return "";
  }
}

export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return url.split("/").slice(0, 3).join("/").toLowerCase();
  }
}

/** Append the blocks of b to a (either may be missing). */
export function joinDocs(a: DocNode | null, b: DocNode | null): DocNode | null {
  if (!a) return b;
  if (!b) return a;
  return { type: "doc", content: [...(a.content ?? []), ...(b.content ?? [])] };
}

/** One proposed finding while a parser collects instances into it. */
export class Group {
  title = "";
  severity: Severity = "info";
  cvssVector = "";
  cwe = "";
  confidence: ImportConfidence | null = null;
  description: DocNode | null = null;
  impact: DocNode | null = null;
  recommendation: DocNode | null = null;
  references: unknown[] = [];
  readonly affected = new Set<string>();
  readonly evidence: ImportEvidence[] = [];
  extraEvidence = 0;

  constructor(
    readonly ruleId: string,
    /** What, besides tool and rule, makes this group distinct (a host, or "" when grouped across hosts). */
    readonly scopeKey: string,
  ) {}

  /** Keep the most severe rating and best confidence across instances. */
  rate(severity: Severity, confidence?: ImportConfidence | null) {
    if (rank(severity) > rank(this.severity)) this.severity = severity;
    const order: (ImportConfidence | null)[] = [null, "tentative", "firm", "certain"];
    if (confidence && order.indexOf(confidence) > order.indexOf(this.confidence)) this.confidence = confidence;
  }

  addAffected(a: string) {
    const v = a.trim();
    if (v) this.affected.add(v.slice(0, 2000));
  }

  addEvidence(e: Partial<ImportEvidence> & { kind: ImportEvidence["kind"] }) {
    if (this.evidence.length >= IMPORT_LIMITS.maxEvidence) {
      this.extraEvidence++;
      return;
    }
    const item: ImportEvidence = {
      kind: e.kind,
      caption: oneLine(e.caption ?? "", 300),
      request: clip(e.request ?? ""),
      response: clip(e.response ?? ""),
      body: clip(e.body ?? ""),
    };
    if (item.request || item.response || item.body) this.evidence.push(item);
  }
}

/** Groups to issues: fingerprints, caps, most severe first. */
export function finish<T extends string>(tool: T, groups: Iterable<Group>, opts: ImportOptions, skipped: number, warnings: string[]): Omit<ImportResult, "tool"> & { tool: T } {
  const all: ImportedIssue[] = [];
  let truncatedAffected = 0;
  for (const g of groups) {
    let affected = [...g.affected];
    if (affected.length > IMPORT_LIMITS.maxAffected) {
      truncatedAffected++;
      affected = affected.slice(0, IMPORT_LIMITS.maxAffected);
    }
    const evidence = [...g.evidence];
    if (g.extraEvidence) {
      evidence.push({ kind: "text", caption: "More instances", request: "", response: "", body: `${g.extraEvidence} more instance${g.extraEvidence === 1 ? "" : "s"} in the scanner export were not attached.` });
    }
    all.push({
      tool,
      ruleId: g.ruleId,
      title: oneLine(g.title || g.ruleId || "Untitled issue"),
      severity: g.severity,
      cvssVector: g.cvssVector,
      cwe: g.cwe,
      affected,
      description: g.description,
      impact: g.impact,
      recommendation: g.recommendation,
      references: cleanRefs(g.references),
      evidence,
      confidence: g.confidence,
      fingerprint: fingerprint([tool, g.ruleId, g.scopeKey]),
    });
  }
  if (truncatedAffected) warnings.push(`${truncatedAffected} issue${truncatedAffected === 1 ? "" : "s"} listed more than ${IMPORT_LIMITS.maxAffected} affected assets; only the first ${IMPORT_LIMITS.maxAffected} were kept.`);
  const sorted = all.map((x, k) => ({ x, k })).sort((a, b) => rank(b.x.severity) - rank(a.x.severity) || a.k - b.k).map((e) => e.x);
  const max = Math.max(1, Math.floor(opts.maxIssues ?? IMPORT_LIMITS.maxIssues));
  if (sorted.length > max) {
    warnings.push(`The file has ${sorted.length} issues. Only the ${max} most severe were imported.`);
    skipped += sorted.length - max;
  }
  return { tool, issues: sorted.slice(0, max), skipped, warnings };
}

// Reading JSON that somebody else's tool wrote.
export type Json = Record<string, unknown>;
export const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
export const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** One thing is a list of one: some tools leave out the brackets. */
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);
