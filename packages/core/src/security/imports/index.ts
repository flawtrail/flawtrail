import { parseBurp } from "./burp";
import { parseNessus } from "./nessus";
import { parseNuclei, readNucleiRows } from "./nuclei";
import { parseSarif } from "./sarif";
import { parseZap } from "./zap";
import { readProlog } from "./xml";
import { IMPORT_LIMITS, IMPORT_TOOL_META, ImportError, type ImportOptions, type ImportResult, type ImportTool } from "./types";

export {
  IMPORT_TOOLS,
  IMPORT_TOOL_META,
  IMPORT_LIMITS,
  ImportError,
  type ImportTool,
  type ImportConfidence,
  type ImportEvidence,
  type ImportedIssue,
  type ImportResult,
  type ImportOptions,
} from "./types";
export { htmlToDoc, textToDoc } from "./html";
export { issueFingerprint, issuesToImport, type ProposedIssue } from "./plugin";

/** The name of an XML file's outermost element, or "". */
export const xmlRootOf = (text: string): string => (text.trimStart().startsWith("<") ? readProlog(text.trimStart().slice(0, 64 * 1024)).rootName : "");

const PARSERS: Record<ImportTool, (text: string, opts: ImportOptions) => ImportResult> = {
  burp: parseBurp,
  nessus: parseNessus,
  nuclei: parseNuclei,
  zap: parseZap,
  sarif: parseSarif,
};

const XML_ROOTS: Record<string, ImportTool> = { issues: "burp", NessusClientData_v2: "nessus", OWASPZAPReport: "zap" };

/** Which tool produced a file: from its content, falling back on the extension. */
export function detectImportTool(fileName: string, text: string): ImportTool | null {
  const head = String(text ?? "").replace(/^﻿/, "").trimStart();
  if (head.startsWith("<")) {
    const tool = XML_ROOTS[readProlog(head.slice(0, 64 * 1024)).rootName];
    if (tool) return tool;
  } else if (head.startsWith("{") || head.startsWith("[")) {
    let doc: unknown;
    try {
      doc = JSON.parse(head);
    } catch {
      doc = undefined;
    }
    if (doc && typeof doc === "object" && !Array.isArray(doc)) {
      const o = doc as Record<string, unknown>;
      if (Array.isArray(o.runs) && (o.version === "2.1.0" || /sarif/i.test(String(o.$schema ?? "")))) return "sarif";
      if ("site" in o && ("@programName" in o || "@version" in o || "@generated" in o)) return "zap";
      if ("template-id" in o || "templateID" in o) return "nuclei";
    } else if (Array.isArray(doc)) {
      const first = doc.find((x) => x && typeof x === "object") as Record<string, unknown> | undefined;
      if (first && ("template-id" in first || "templateID" in first)) return "nuclei";
    } else if (head.startsWith("{")) {
      // JSON Lines: look at the first few rows only.
      const { rows } = readNucleiRows(head.split(/\r?\n/).slice(0, 5).join("\n"));
      const first = rows[0] as Record<string, unknown> | undefined;
      if (first && typeof first === "object" && ("template-id" in first || "templateID" in first)) return "nuclei";
    }
  }
  const ext = /\.[a-z0-9]+$/i.exec(String(fileName ?? "").trim())?.[0]?.toLowerCase() ?? "";
  if (ext === ".nessus") return "nessus";
  if (ext === ".sarif") return "sarif";
  if (ext === ".jsonl") return "nuclei";
  return null;
}

/**
 * Parse a scanner export into proposed findings, grouped and capped.
 * Throws ImportError (with a message for the uploader) when the file is too
 * large, isn't what the tool produces, or isn't well-formed.
 */
export function parseScan(tool: ImportTool, text: string, opts: ImportOptions = {}): ImportResult {
  const meta = IMPORT_TOOL_META[tool];
  if (!meta) throw new ImportError("Unknown scanner.");
  if (typeof text !== "string") throw new ImportError("The file is empty.");
  if (text.length > IMPORT_LIMITS.maxChars) throw new ImportError(`The file is larger than ${IMPORT_LIMITS.maxChars / 1024 / 1024} MB. Split the scan or export fewer issues.`);
  if (!text.trim()) throw new ImportError("The file is empty.");
  try {
    return PARSERS[tool](text, opts);
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError(`This doesn't look like a ${meta.label} export: ${meta.accepts}.`);
  }
}
