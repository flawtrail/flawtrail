import { severityFromScore, type Severity } from "../severity";
import { textToDoc } from "./html";
import { Group, cweOf, finish } from "./util";
import { ImportError, type ImportOptions, type ImportResult } from "./types";

// SARIF 2.1.0 from code scanners (CodeQL, Semgrep, …). One proposed finding
// per rule per tool, with every "path:line" it fired on in `affected` — a
// code review reports "SQL injection in 4 places", not four findings.
// Severity comes from the rule's security-severity score when the tool gives
// one (CodeQL does), otherwise from the SARIF level. Results suppressed in
// source or marked absent from the baseline are skipped.

const LEVEL: Record<string, Severity> = { error: "high", warning: "medium", note: "low", none: "info" };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textField = (v: unknown) => (isObj(v) ? str(v.text) || str(v.markdown) : "");

export function parseSarif(text: string, opts: ImportOptions): ImportResult {
  let doc: unknown;
  try {
    doc = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new ImportError("This SARIF file isn't valid JSON.");
  }
  if (!isObj(doc) || !Array.isArray(doc.runs)) throw new ImportError("This doesn't look like a SARIF file (it has no \"runs\").");
  if (doc.version !== undefined && str(doc.version) !== "2.1.0") throw new ImportError(`SARIF version ${str(doc.version)} isn't supported. Export SARIF 2.1.0.`);

  const warnings: string[] = [];
  let skipped = 0;
  let results = 0;
  const groups = new Map<string, Group>();

  for (const run of doc.runs) {
    if (!isObj(run)) continue;
    const driver = isObj(run.tool) && isObj(run.tool.driver) ? run.tool.driver : {};
    const toolName = str(driver.name).trim() || "SARIF";
    const rules = list(driver.rules).filter(isObj);
    const ruleById = new Map(rules.map((r) => [str(r.id), r] as const));

    for (const res of list(run.results)) {
      if (!isObj(res)) continue;
      results++;
      if (list(res.suppressions).length || res.baselineState === "absent") {
        skipped++;
        continue;
      }
      const ref = isObj(res.rule) ? res.rule : {};
      const index = typeof res.ruleIndex === "number" ? res.ruleIndex : typeof ref.index === "number" ? ref.index : -1;
      const ruleId = str(res.ruleId) || str(ref.id) || (index >= 0 ? str(rules[index]?.id) : "");
      const rule = ruleById.get(ruleId) ?? (index >= 0 ? rules[index] : undefined) ?? {};
      const message = textField(res.message).trim();
      if (!ruleId && !message) {
        skipped++;
        continue;
      }
      const id = ruleId || message.slice(0, 80);
      const props = isObj(res.properties) ? res.properties : {};
      const ruleProps = isObj(rule.properties) ? rule.properties : {};
      const score = Number(str(props["security-severity"]) || str(ruleProps["security-severity"]));
      const level = str(res.level) || (isObj(rule.defaultConfiguration) ? str(rule.defaultConfiguration.level) : "") || "warning";
      const severity = (str(props["security-severity"]) || str(ruleProps["security-severity"])) && Number.isFinite(score) ? (severityFromScore(score) ?? "info") : (LEVEL[level] ?? "medium");

      const key = `${toolName.toLowerCase()}|${id}`;
      let g = groups.get(key);
      if (!g) {
        g = new Group(id, toolName.toLowerCase());
        g.title = textField(rule.shortDescription).trim() || str(rule.name).trim() || message.split("\n")[0]!.trim() || id;
        const full = textField(rule.fullDescription).trim();
        g.description = full ? textToDoc(full) : message ? textToDoc(message) : null;
        const help = textField(rule.help).trim();
        g.recommendation = help ? textToDoc(help) : null;
        g.cwe = cweOf(list(ruleProps.tags).map(str).filter((t) => /cwe/i.test(t)));
        if (str(rule.helpUri)) g.references.push(str(rule.helpUri));
        groups.set(key, g);
      }
      g.rate(severity);
      const locations = list(res.locations).filter(isObj);
      if (!locations.length) g.addAffected(toolName);
      for (const loc of locations) {
        const phys = isObj(loc.physicalLocation) ? loc.physicalLocation : {};
        const uri = isObj(phys.artifactLocation) ? str(phys.artifactLocation.uri) : "";
        const region = isObj(phys.region) ? phys.region : {};
        const line = typeof region.startLine === "number" ? region.startLine : 0;
        const where = uri ? (line ? `${uri}:${line}` : uri) : toolName;
        g.addAffected(where);
        const snippet = isObj(region.snippet) ? str(region.snippet.text) : "";
        if (message || snippet) g.addEvidence({ kind: "text", caption: where, body: [message, snippet && `\n${snippet}`].filter(Boolean).join("\n") });
      }
    }
  }
  if (!results) warnings.push("The file contains no results.");
  return finish("sarif", groups.values(), opts, skipped, warnings);
}
