import type { Severity } from "../severity";
import { textToDoc } from "./html";
import { Group, cveLink, cweOf, finish, hostOf, normaliseCvss } from "./util";
import { ImportError, type ImportOptions, type ImportResult } from "./types";

// Nuclei results: JSON Lines (-jsonl, one result per line) or a JSON array
// (-json-export). Grouped by template (and matcher) per host, with every
// matched URL in `affected`, like the web scanners.

const SEVERITY: Record<string, Severity> = { critical: "critical", high: "high", medium: "medium", low: "low", info: "info", unknown: "info" };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);

/** Rows of a Nuclei export; malformed lines are counted, not fatal. */
export function readNucleiRows(text: string): { rows: unknown[]; bad: number } {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (!trimmed) return { rows: [], bad: 0 };
  if (trimmed.startsWith("[")) {
    try {
      const v = JSON.parse(trimmed);
      return { rows: Array.isArray(v) ? v : [], bad: 0 };
    } catch {
      throw new ImportError("This Nuclei JSON export isn't valid JSON.");
    }
  }
  const rows: unknown[] = [];
  let bad = 0;
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      bad++;
    }
  }
  if (!rows.length && trimmed.startsWith("{")) {
    try {
      return { rows: [JSON.parse(trimmed)], bad: 0 };
    } catch {
      /* fall through */
    }
  }
  return { rows, bad };
}

export function parseNuclei(text: string, opts: ImportOptions): ImportResult {
  const { rows, bad } = readNucleiRows(text);
  const warnings: string[] = [];
  let skipped = bad;
  if (bad) warnings.push(`${bad} line${bad === 1 ? "" : "s"} could not be read and ${bad === 1 ? "was" : "were"} skipped.`);
  const groups = new Map<string, Group>();
  let valid = 0;

  for (const row of rows) {
    if (!isObj(row)) {
      skipped++;
      continue;
    }
    const templateId = str(row["template-id"] ?? row.templateID ?? row.template_id).trim();
    const info = isObj(row.info) ? row.info : null;
    if (!templateId || !info) {
      skipped++;
      continue;
    }
    valid++;
    const matcher = str(row["matcher-name"] ?? row.matcher_name).trim();
    const ruleId = matcher ? `${templateId}:${matcher}` : templateId;
    const matched = str(row["matched-at"] ?? row.matched ?? row.host).trim();
    const host = str(row.host).trim() || matched;
    const hostKey = /^https?:\/\//i.test(host) ? hostOf(host) : host.toLowerCase().replace(/:\d+$/, "");
    const key = `${ruleId}|${hostKey}`;
    let g = groups.get(key);
    if (!g) {
      g = new Group(ruleId, hostKey);
      const name = str(info.name).trim() || templateId;
      g.title = matcher ? `${name} (${matcher})` : name;
      const description = str(info.description).trim();
      g.description = description ? textToDoc(description) : null;
      const impact = str(info.impact).trim();
      g.impact = impact ? textToDoc(impact) : null;
      const remediation = str(info.remediation).trim();
      g.recommendation = remediation ? textToDoc(remediation) : null;
      const cls = isObj(info.classification) ? info.classification : {};
      g.cvssVector = normaliseCvss(cls["cvss-metrics"]);
      g.cwe = cweOf(list(cls["cwe-id"]).map(str));
      g.references.push(...list(cls["cve-id"]).map(str).filter((c) => /^CVE-\d{4}-\d+$/i.test(c)).map(cveLink), ...list(info.reference).map(str));
      groups.set(key, g);
    }
    g.rate(SEVERITY[str(info.severity).toLowerCase()] ?? "info");
    g.addAffected(matched || host);
    const request = str(row.request);
    const response = str(row.response);
    const extracted = list(row["extracted-results"] ?? row.extracted_results).map(str).filter(Boolean);
    if (request || response) {
      g.addEvidence({ kind: "http", caption: matched, request, response, body: extracted.length ? `Extracted: ${extracted.join(", ")}` : "" });
    } else if (extracted.length || row["curl-command"]) {
      g.addEvidence({ kind: "text", caption: matched, body: [extracted.length ? `Extracted: ${extracted.join("\n")}` : "", str(row["curl-command"])].filter(Boolean).join("\n\n") });
    }
  }
  if (!valid && rows.length + bad > 0) throw new ImportError("This doesn't look like Nuclei output. Run nuclei with -jsonl (or -json-export) and upload that file.");
  if (!valid) warnings.push("The file contains no results.");
  return finish("nuclei", groups.values(), opts, skipped, warnings);
}
