import type { Severity } from "../severity";
import { richText } from "./html";
import { Group, joinDocs, cweOf, finish, hostOf, hrefs } from "./util";
import { ImportError, type ImportConfidence, type ImportOptions, type ImportResult } from "./types";
import { arr, attr, obj, parseXml, textOf } from "./xml";

// OWASP ZAP traditional report, JSON or XML. ZAP already reports one alert
// per rule per site with its instances; we keep that grouping (merging any
// repeats of the same rule on the same site), list every instance URL in
// `affected`, and attach the parameter/attack/evidence of each instance.
// Alerts with confidence 0 are ZAP's own "false positive" marking: skipped.

const RISK: Severity[] = ["info", "low", "medium", "high"];
const RISK_WORD: Record<string, Severity> = { informational: "info", info: "info", low: "low", medium: "medium", high: "high" };
const CONFIDENCE: Record<string, ImportConfidence> = { "1": "tentative", "2": "firm", "3": "firm", "4": "certain" };

interface ZapInstance {
  uri: string;
  method: string;
  param: string;
  attack: string;
  evidence: string;
  otherinfo: string;
}
interface ZapAlert {
  pluginid: string;
  alertRef: string;
  name: string;
  riskcode: string;
  riskdesc: string;
  confidence: string;
  desc: string;
  solution: string;
  otherinfo: string;
  reference: string;
  cweid: string;
  instances: ZapInstance[];
}
interface ZapSite {
  name: string;
  alerts: ZapAlert[];
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);

function fromJson(doc: unknown): ZapSite[] {
  if (!isObj(doc) || !("site" in doc)) throw new ImportError("This doesn't look like a ZAP report. Generate the \"Traditional JSON Report\" (or XML) in ZAP and upload that file.");
  return list(doc.site).filter(isObj).map((site) => ({
    name: str(site["@name"] ?? site.name),
    alerts: list(site.alerts).filter(isObj).map((a) => ({
      pluginid: str(a.pluginid),
      alertRef: str(a.alertRef),
      name: str(a.name ?? a.alert),
      riskcode: str(a.riskcode),
      riskdesc: str(a.riskdesc),
      confidence: str(a.confidence),
      desc: str(a.desc),
      solution: str(a.solution),
      otherinfo: str(a.otherinfo),
      reference: str(a.reference),
      cweid: str(a.cweid),
      instances: list(a.instances).filter(isObj).map((i) => ({
        uri: str(i.uri),
        method: str(i.method),
        param: str(i.param),
        attack: str(i.attack),
        evidence: str(i.evidence),
        otherinfo: str(i.otherinfo),
      })),
    })),
  }));
}

function fromXml(text: string): ZapSite[] {
  const { root, doc } = parseXml(text, "ZAP report");
  if (root !== "OWASPZAPReport") throw new ImportError("This doesn't look like a ZAP XML report (it should start with <OWASPZAPReport>).");
  return arr(obj(doc.OWASPZAPReport).site).map((site) => ({
    name: attr(site, "name"),
    alerts: arr(obj(obj(site).alerts).alertitem).map((raw) => {
      const a = obj(raw);
      return {
        pluginid: textOf(a.pluginid),
        alertRef: textOf(a.alertRef),
        name: textOf(a.name) || textOf(a.alert),
        riskcode: textOf(a.riskcode),
        riskdesc: textOf(a.riskdesc),
        confidence: textOf(a.confidence),
        desc: textOf(a.desc),
        solution: textOf(a.solution),
        otherinfo: textOf(a.otherinfo),
        reference: textOf(a.reference),
        cweid: textOf(a.cweid),
        instances: arr(obj(a.instances).instance).map((ir) => {
          const i = obj(ir);
          return { uri: textOf(i.uri), method: textOf(i.method), param: textOf(i.param), attack: textOf(i.attack), evidence: textOf(i.evidence), otherinfo: textOf(i.otherinfo) };
        }),
      };
    }),
  }));
}

export function parseZap(text: string, opts: ImportOptions): ImportResult {
  const trimmed = text.replace(/^﻿/, "").trimStart();
  let sites: ZapSite[];
  if (trimmed.startsWith("<")) sites = fromXml(trimmed);
  else {
    let doc: unknown;
    try {
      doc = JSON.parse(trimmed);
    } catch {
      throw new ImportError("This ZAP report isn't valid JSON.");
    }
    sites = fromJson(doc);
  }

  const warnings: string[] = [];
  let skipped = 0;
  let alerts = 0;
  const groups = new Map<string, Group>();
  for (const site of sites) {
    const siteKey = hostOf(site.name);
    for (const a of site.alerts) {
      alerts++;
      const code = Number(a.riskcode);
      const severity = (Number.isInteger(code) && code >= 0 && code <= 3 ? RISK[code] : undefined) ?? RISK_WORD[a.riskdesc.split(/\s/)[0]!.toLowerCase()];
      if (a.confidence.trim() === "0" || !severity || !a.name.trim()) {
        skipped++;
        continue;
      }
      const ruleId = a.alertRef.trim() || a.pluginid.trim() || a.name.trim();
      const key = `${ruleId}|${siteKey}`;
      let g = groups.get(key);
      if (!g) {
        g = new Group(ruleId, siteKey);
        g.title = a.name.trim();
        g.description = joinDocs(richText(a.desc, "html"), richText(a.otherinfo, "html"));
        g.recommendation = richText(a.solution, "html");
        g.cwe = cweOf(a.cweid);
        g.references.push(...hrefs(a.reference));
        groups.set(key, g);
      }
      g.rate(severity, CONFIDENCE[a.confidence.trim()] ?? null);
      if (!a.instances.length) g.addAffected(site.name);
      for (const i of a.instances) {
        g.addAffected(i.uri || site.name);
        const lines = [
          i.param && `Parameter: ${i.param}`,
          i.attack && `Attack: ${i.attack}`,
          i.evidence && `Evidence: ${i.evidence}`,
          i.otherinfo && `Other information: ${i.otherinfo}`,
        ].filter(Boolean);
        if (lines.length) g.addEvidence({ kind: "text", caption: `${i.method ? `${i.method} ` : ""}${i.uri}`, body: lines.join("\n") });
      }
    }
  }
  if (!alerts) warnings.push("The report contains no alerts.");
  return finish("zap", groups.values(), opts, skipped, warnings);
}
