import { xmlAttr, xmlChildren, xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { type About, clean, cveLinks, type Importer, Issues, oneLine, place, readXml, type Severity, severityOf, webLinks, were } from "./issues.ts";

// OpenVAS / Greenbone reports in XML: the file from the web page (<report>)
// and the answer of GMP's get_reports (<get_reports_response>). Grouped by
// test across every host, like Nessus: one finding with the places it was
// seen, and what the scanner saw at each as evidence.
//
// Format: https://docs.greenbone.net/API/GMP/gmp-22.7.html#type_result

/** Greenbone's own web page hides results it is less sure of than this. */
const SURE_ENOUGH = 70;
const BY_THREAT = new Map<string, Severity>([["critical", "critical"], ["high", "high"], ["medium", "medium"], ["low", "low"], ["log", "info"]]);

export const openvas: Importer = ({ text, includeInformational }, flawtrail) => {
  const doc = readXml(flawtrail, text);
  const outer = doc.report ?? xmlChildren(doc.get_reports_response?.[0], "report");
  // The report itself is inside a second <report>, which can also come alone.
  const reports = outer.flatMap((r) => (xmlChildren(r, "report").length ? xmlChildren(r, "report") : [r]));
  const lists = reports.flatMap((r) => xmlChildren(r, "results"));
  if (!lists.length) throw new Error("There are no results in this file. Export the report in the format XML, or ask GMP for it with details=\"1\" and no other format_id.");

  const issues = new Issues();
  const left = { broken: 0, informational: 0, falsePositive: 0, gone: 0 };
  let results = 0;
  let unsure = 0;
  for (const r of lists.flatMap((l) => xmlChildren(l, "result"))) {
    results++;
    const nvt = child(r, "nvt");
    const rule = xmlAttr(nvt, "oid");
    const title = textOf(nvt, "name") || textOf(r, "name");
    const score = parseFloat(textOf(r, "severity"));
    const threat = textOf(r, "threat").toLowerCase();
    // Below zero is a false positive, a debug message or an error of the scanner.
    const severity = Number.isFinite(score) ? (score < 0 ? null : severityOf(score)) : BY_THREAT.get(threat);
    if (score === -1 || threat === "false positive") left.falsePositive++;
    // A report that compares two scans also lists what is no longer there.
    else if (textOf(r, "delta").startsWith("gone")) left.gone++;
    else if (!severity || !rule || !title) left.broken++;
    else if (severity === "info" && !includeInformational) left.informational++;
    else {
      const host = child(r, "host");
      const port = /(\d{1,5})\/(tcp|udp|sctp)/i.exec(textOf(r, "port"));
      const where = place(xmlText(host).trim(), port ? `${port[1]}/${port[2]!.toLowerCase()}` : "", textOf(host, "hostname"));
      const quality = textOf(child(r, "qod"), "value");
      const confidence = quality && Number(quality) < SURE_ENOUGH ? "tentative" : undefined;
      if (confidence) unsure++;
      issues.add(rule, { severity, confidence, where: [where], evidence: [{ caption: where, text: evidence(r, nvt, quality) }] }, () => about(r, nvt, title));
    }
  }

  issues.skipped = left.broken + left.informational + left.falsePositive + left.gone;
  if (!results) issues.warn("The report has no results. A filter in Greenbone may hide them.");
  if (unsure) issues.warn(`${were(unsure, "uncertain result")} included (quality of detection under ${SURE_ENOUGH}%). The evidence says which: check those by hand first.`);
  if (left.informational) issues.warn(`${were(left.informational, "informational result")} left out (“Log” in Greenbone).`);
  if (left.falsePositive) issues.warn(`${were(left.falsePositive, "result")} left out: marked as false positive in Greenbone.`);
  if (left.gone) issues.warn(`${were(left.gone, "result")} left out: no longer found by the newer scan.`);
  if (left.broken) issues.warn(`${were(left.broken, "result")} skipped: no test, name or severity could be read.`);
  return issues.result();
};

const child = (node: XmlNode | undefined, name: string) => xmlChildren(node, name)[0];
const textOf = (node: XmlNode | undefined, name: string) => xmlText(child(node, name)).trim();

/** The severity before someone changed it in Greenbone, or "". */
function changedFrom(r: XmlNode): string {
  const original = textOf(r, "original_severity");
  return original && Number(original) !== Number(textOf(r, "severity")) ? original : "";
}

/** CVSS vectors of the test, the newest version first. */
const vectors = (nvt: XmlNode | undefined) => xmlChildren(child(nvt, "severities"), "severity").map((s) => textOf(s, "value")).filter(Boolean).sort().reverse();

function about(r: XmlNode, nvt: XmlNode | undefined, title: string): About {
  // summary=…|insight=…|affected=…; a text can have a | of its own.
  const tags = new Map(textOf(nvt, "tags").split(/\|(?=[a-z_]{1,30}=)/).map((t) => [t.slice(0, t.indexOf("=")), t.slice(t.indexOf("=") + 1).trim()] as const));
  const refs = xmlChildren(child(nvt, "refs"), "ref").map((ref) => ({ type: xmlAttr(ref, "type").toLowerCase(), id: xmlAttr(ref, "id") }));
  const idsOf = (type: RegExp) => refs.filter((ref) => type.test(ref.type)).map((ref) => ref.id);
  const advisories = idsOf(/cert/);
  return {
    title,
    description: clean(
      [
        tags.get("summary"),
        textOf(nvt, "type") === "cve" && "Greenbone found software on the host that is on the public list for this CVE. It compared names and versions; nothing was tested.",
        tags.get("insight"),
        tags.get("affected") && `Affected software: ${tags.get("affected")}`,
        advisories.length && `CERT advisories: ${advisories.slice(0, 10).join(", ")}${advisories.length > 10 ? ` and ${advisories.length - 10} more` : ""}`,
      ].filter(Boolean).join("\n\n"),
      20_000,
    ),
    impact: clean(tags.get("impact") ?? "", 20_000),
    recommendation: clean(textOf(nvt, "solution") || (tags.get("solution") ?? ""), 20_000),
    // Someone who changed the severity in Greenbone didn't change the vector with it.
    cvss: changedFrom(r) ? undefined : vectors(nvt).find((v) => v.length < 200 && v.startsWith("CVSS:")),
    references: [...cveLinks([...idsOf(/^cve/), textOf(nvt, "cve")].join(" ")), ...webLinks(idsOf(/^ur[il]$/))],
  };
}

function evidence(r: XmlNode, nvt: XmlNode | undefined, quality: string): string {
  const type = textOf(child(r, "qod"), "type");
  const path = textOf(r, "path");
  const cpe = xmlAttr(child(nvt, "cpe"), "id");
  const head = [
    `Severity: ${textOf(r, "severity") || textOf(r, "threat")}${changedFrom(r) && ` (changed in Greenbone, was ${changedFrom(r)})`}`,
    vectors(nvt)[0] && `CVSS: ${vectors(nvt)[0]}`,
    quality && `Quality of detection: ${quality}%${type ? ` (${type})` : ""}`,
    quality && Number(quality) < SURE_ENOUGH && "Greenbone isn't sure about this one. Check it by hand.",
    path && `Path: ${path}`,
    cpe && `Software: ${cpe}`,
  ].filter(Boolean).map((l) => oneLine(String(l), 500));
  return `${head.join("\n")}\n\n${textOf(r, "description")}`;
}
