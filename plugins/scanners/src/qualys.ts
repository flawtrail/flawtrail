import { xmlAttr, xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { htmlLinks, htmlText } from "./html.ts";
import { type About, cveLinks, type Importer, Issues, oneLine, place, type Severity, vectorOf, webLinks } from "./issues.ts";
import { fromCsv } from "./qualys-csv.ts";
import { kindOf, type QualysResult, seen } from "./qualys-result.ts";
import { fromWas } from "./qualys-was.ts";
import { all, child, readXml, textOf } from "./xml.ts";

// Qualys, in the four ways it gives results away: the results of a scan (<SCAN>),
// a report (<ASSET_DATA_REPORT>), both as CSV, and a report on web applications
// (<WAS_…_REPORT>). They all name a problem by its QID, so that is the rule.
//
// Formats: scan-1.dtd and asset_data_report.dtd, in
// https://cdn2.qualys.com/docs/qualys-api-vmpc-dtd-reference.pdf

/** What Qualys calls minimal, medium, serious, critical and urgent. */
const LEVELS = new Map<number, Severity>([[1, "low"], [2, "low"], [3, "medium"], [4, "high"], [5, "critical"]]);
const WAS = ["WAS_SCAN_REPORT", "WAS_WEBAPP_REPORT"];

export const qualys: Importer = ({ text, includeInformational }, flawtrail) => {
  const issues = new Issues();
  let results = 0;
  const left = { broken: 0, informational: 0, settled: 0 };
  for (const r of text.trimStart().startsWith("<") ? fromXml(readXml(flawtrail, text), issues) : fromCsv(text)) {
    results++;
    const severity = r.kind === "information" ? "info" : LEVELS.get(r.level);
    if (r.kind === "settled") left.settled++;
    else if (!/^\d{1,9}$/.test(r.qid) || !severity) left.broken++;
    else if (severity === "info" && !includeInformational) left.informational++;
    else {
      const notes = [
        r.kind === "potential" && "Qualys isn't sure about this one (a potential vulnerability). Check it by hand.",
        r.kind !== "information" && `Severity: ${r.level} of 5`,
        ...r.notes,
      ].filter((n) => typeof n === "string" && n).map((n) => oneLine(n as string, 500));
      const { request, response } = r;
      issues.add(`qualys:${r.qid}`, {
        severity,
        confidence: r.kind === "potential" ? "tentative" : undefined,
        where: [r.where],
        evidence: [{ caption: r.caption ?? r.where, text: [notes.join("\n"), r.seen].filter(Boolean).join("\n\n"), request, response }],
      }, () => {
        const about = r.about();
        return { ...about, title: about.title || `Qualys QID ${r.qid}` };
      });
    }
  }
  if (!results) issues.warn("There are no results in this file.");
  issues.leave(left.informational, "result", "“Information gathered” in Qualys. Include informational issues to import them");
  issues.leave(left.settled, "result", "fixed or ignored in Qualys");
  issues.leave(left.broken, "result", "its QID, severity or description is missing");
  return issues.result();
};

function fromXml(doc: ReturnType<typeof readXml>, issues: Issues): Iterable<QualysResult> {
  const was = WAS.map((name) => doc[name]?.[0]).find((r) => r !== undefined);
  const report = doc.SCAN?.[0] ?? doc.ASSET_DATA_REPORT?.[0] ?? was;
  if (doc.HOST_LIST_VM_DETECTION_OUTPUT) throw new Error("This list of detections from the API has only numbers, no texts. Import the results of the scan or a report instead, as XML or CSV.");
  if (report === undefined) throw new Error("This isn't a Qualys file that can be read. Download the scan results or a report as XML or CSV.");
  const failed = textOf(report, "ERROR");
  if (failed) throw new Error(`Qualys wrote an error in this file instead of results: ${oneLine(failed, 200)}`);
  if (was !== undefined) return fromWas(was);
  return doc.SCAN ? fromScan(report, issues) : fromReport(report);
}

// ── The results of a scan ──

function* fromScan(scan: XmlNode, issues: Issues): Generator<QualysResult> {
  const status = xmlText(all(scan, "HEADER", "KEY").find((k) => xmlAttr(k, "value") === "STATUS")).trim();
  if (/cancel|paus|interrupt|error/i.test(status)) issues.warn(`The status of the scan is ${status.toLowerCase()}, so it isn't complete.`);
  for (const host of [...all(scan, "IP"), ...all(scan, "IPV6")]) {
    const name = xmlAttr(host, "name");
    for (const [list, entry, kind] of [["VULNS", "VULN", "confirmed"], ["PRACTICES", "PRACTICE", "potential"], ["INFOS", "INFO", "information"], ["SERVICES", "SERVICE", "information"]] as const) {
      for (const category of all(host, list, "CAT")) {
        const port = xmlAttr(category, "port");
        const where = place(xmlAttr(host, "value"), port && `${port}/${xmlAttr(category, "protocol") || "tcp"}`, xmlAttr(category, "fqdn") || (/^no registered/i.test(name) ? "" : name));
        for (const v of all(category, entry)) {
          const original = xmlAttr(v, "standard-severity");
          yield {
            qid: xmlAttr(v, "number"),
            level: Number(xmlAttr(v, "severity")),
            kind,
            where,
            notes: [original && original !== xmlAttr(v, "severity") && `Changed in Qualys, was ${original}`, scores(v, v, v), textOf(v, "INSTANCE") && `Instance: ${textOf(v, "INSTANCE")}`],
            seen: seen(textOf(v, "RESULT")),
            about: () => about(v, ["DIAGNOSIS", "CONSEQUENCE", "SOLUTION"], [v, v, v], `${xmlAttr(v, "cveid")} `),
          };
        }
      }
    }
  }
}

// ── A report ──

function* fromReport(report: XmlNode): Generator<QualysResult> {
  const details = new Map(all(report, "GLOSSARY", "VULN_DETAILS_LIST", "VULN_DETAILS").map((d) => [textOf(d, "QID"), d]));
  for (const host of all(report, "HOST_LIST", "HOST")) {
    const address = textOf(host, "IP") || textOf(host, "IPV6");
    for (const v of all(host, "VULN_INFO_LIST", "VULN_INFO")) {
      const qid = textOf(v, "QID");
      const d = details.get(qid);
      const port = textOf(v, "PORT");
      const scored = [child(d, "CVSS4_SCORE"), child(d, "CVSS3_SCORE"), child(d, "CVSS_SCORE")] as const;
      yield {
        qid,
        level: Number(textOf(d, "SEVERITY")),
        kind: /^fixed$/i.test(textOf(v, "VULN_STATUS")) ? "settled" : kindOf(textOf(v, "TYPE")),
        where: place(address, port && `${port}/${textOf(v, "PROTOCOL") || "tcp"}`, textOf(v, "FQDN") || textOf(host, "DNS")),
        notes: [scores(...scored), textOf(v, "INSTANCE") && `Instance: ${textOf(v, "INSTANCE")}`],
        seen: seen(textOf(v, "RESULT")),
        about: () => about(d, ["THREAT", "IMPACT", "SOLUTION"], scored),
      };
    }
  }
}

type Scored = readonly (XmlNode | undefined)[];
function scores(four: XmlNode | undefined, three: XmlNode | undefined, two: XmlNode | undefined): string {
  const [score = "", name = ""] = [[textOf(four, "CVSS4_BASE"), "4.0"], [textOf(three, "CVSS3_BASE"), "3"], [textOf(two, "CVSS_BASE"), "2"]].find(([s]) => s && s !== "-") ?? [];
  return score && `CVSS ${name}: ${score}`;
}

function about(v: XmlNode | undefined, [threat, impact, solution]: [string, string, string], [four, three]: Scored, more = ""): About {
  const text = (name: string) => [textOf(v, name), textOf(v, `${name}_COMMENT`)].map(htmlText).filter(Boolean).join("\n\n");
  const ids = (list: string, one: string) => all(v, list, one).map((r) => ({ id: textOf(r, "ID"), url: textOf(r, "URL") }));
  const vendor = ids("VENDOR_REFERENCE_LIST", "VENDOR_REFERENCE");
  const exploits = [...new Set(all(v, "CORRELATION", "EXPLOITABILITY", "EXPLT_SRC").map((s) => oneLine(textOf(s, "SRC_NAME"))).filter(Boolean))];
  return {
    title: oneLine(htmlText(textOf(v, "TITLE"))),
    description: [text(threat), exploits.length && `Public exploits are known: ${exploits.join(", ")}.`].filter(Boolean).join("\n\n"),
    impact: text(impact),
    recommendation: text(solution),
    cvss: vectorOf(textOf(four, "CVSS4_BASE")) ?? vectorOf(textOf(three, "CVSS3_BASE"), textOf(three, "CVSS3_VERSION") || undefined),
    references: [...cveLinks(more + ids("CVE_ID_LIST", "CVE_ID").map((r) => r.id).join(" ")), ...webLinks(vendor.map((r) => r.url)), ...htmlLinks(textOf(v, solution))],
  };
}
