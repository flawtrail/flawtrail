import type { DocNode } from "../../document";
import type { Severity } from "../severity";

// Scanner imports turn a tool's export into proposed findings for the triage
// queue. Nothing here touches the database: the server dedupes on
// `fingerprint` and creates findings in the "triage" state.

export const IMPORT_TOOLS = ["burp", "nessus", "nuclei", "zap", "sarif"] as const;
export type ImportTool = (typeof IMPORT_TOOLS)[number];

export const IMPORT_TOOL_META: Record<ImportTool, { label: string; accepts: string; extensions: string[] }> = {
  burp: { label: "Burp Suite", accepts: "Burp Suite issues export (XML, \"Report issues\" → XML)", extensions: [".xml"] },
  nessus: { label: "Nessus", accepts: "Nessus scan export (.nessus, format v2)", extensions: [".nessus", ".xml"] },
  nuclei: { label: "Nuclei", accepts: "Nuclei results (JSON Lines from -jsonl, or a JSON array from -json-export)", extensions: [".jsonl", ".json"] },
  zap: { label: "OWASP ZAP", accepts: "ZAP traditional report (JSON or XML)", extensions: [".json", ".xml"] },
  sarif: { label: "SARIF", accepts: "SARIF 2.1.0 from a code scanner (CodeQL, Semgrep, …)", extensions: [".sarif", ".json"] },
};

export const IMPORT_LIMITS = {
  /** Largest export accepted, in characters (≈ bytes for scanner output). */
  maxChars: 25 * 1024 * 1024,
  /** Default cap on proposed findings per import (the most severe are kept). */
  maxIssues: 2000,
  /** Raw request, response and tool output, per field. */
  maxField: 64 * 1024,
  /** Evidence items kept per proposed finding. */
  maxEvidence: 10,
  /** Affected assets listed per proposed finding. */
  maxAffected: 500,
  maxReferences: 50,
} as const;

/** How sure the scanner is (Burp and ZAP report it; the others don't). */
export type ImportConfidence = "certain" | "firm" | "tentative";

export interface ImportEvidence {
  kind: "http" | "text";
  caption: string;
  /** http: raw request. */
  request: string;
  /** http: raw response. */
  response: string;
  /** text: tool output or the scanner's note on this instance. */
  body: string;
}

export interface ImportedIssue {
  /** One of IMPORT_TOOLS, or a plugin's id. */
  tool: string;
  /** The scanner's rule: Burp issue type, Nessus plugin id, Nuclei template id, ZAP plugin id, SARIF rule id. */
  ruleId: string;
  title: string;
  severity: Severity;
  /** Canonical CVSS 3.1 or 4.0 base vector, or "" when the scanner gave none we can score. */
  cvssVector: string;
  /** CWE number without prefix ("79"), or "". */
  cwe: string;
  affected: string[];
  description: DocNode | null;
  impact: DocNode | null;
  recommendation: DocNode | null;
  references: string[];
  evidence: ImportEvidence[];
  confidence: ImportConfidence | null;
  /** Identifies the group (tool, rule and — where grouped per host — the host), not the exact asset list. */
  fingerprint: string;
}

export interface ImportResult {
  tool: ImportTool;
  issues: ImportedIssue[];
  /** Items left out: informational Nessus items, false positives, malformed lines, issues over the cap. */
  skipped: number;
  warnings: string[];
}

export interface ImportOptions {
  /** Cap on proposed findings (default IMPORT_LIMITS.maxIssues). */
  maxIssues?: number;
  /** Nessus: keep severity 0 ("None") items. Default false. */
  includeInformational?: boolean;
}

/** A problem with the uploaded file, worded for the person who uploaded it. */
export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}
