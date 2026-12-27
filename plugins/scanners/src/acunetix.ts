import { xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { htmlLinks, htmlText } from "./html.ts";
import { cveLinks, cweOf, type Importer, Issues, oneLine, page, type Severity, vectorOf, webLinks } from "./issues.ts";
import { all, child, readXml, textOf } from "./xml.ts";

// Acunetix: the export as XML (ScanGroup). Acunetix 360 writes the format of
// Invicti. There is no number for a kind of problem, so its name is the rule.
//
// There is no public description of the format. This follows what the open
// source readers of it use, and passes over what isn't there.

const SEVERITIES = new Map<string, Severity>([["critical", "critical"], ["high", "high"], ["medium", "medium"], ["low", "low"], ["informational", "info"], ["info", "info"]]);

export const acunetix: Importer = ({ text, includeInformational }, flawtrail) => {
  const group = readXml(flawtrail, text).ScanGroup?.[0];
  if (!group) throw new Error("This isn't an Acunetix file. Export the scan as XML.");
  const issues = new Issues();
  const left = { broken: 0, informational: 0, falsePositive: 0 };
  let items = 0;
  for (const scan of all(group, "Scan")) {
    const start = textOf(scan, "StartURL");
    const site = /^[a-z]+:\/\/[^/?#]+/i.exec(start)?.[0] ?? start.split("/", 1)[0]!;
    if (/^true$/i.test(textOf(scan, "Aborted"))) issues.warn(`The scan of ${page(start)} was stopped before it was done, so it isn't complete.`);
    for (const item of all(scan, "ReportItems", "ReportItem")) {
      items++;
      const name = oneLine(textOf(item, "Name"));
      const severity = SEVERITIES.get(textOf(item, "Severity").toLowerCase());
      if (/^(?:true|1)$/i.test(textOf(item, "IsFalsePositive"))) left.falsePositive++;
      else if (!name || !severity) left.broken++;
      else if (severity === "info" && !includeInformational) left.informational++;
      else {
        const affects = textOf(item, "Affects");
        // Some are about the server as a whole, and say "Web Server" here.
        const where = page(/^https?:/i.test(affects) ? affects : affects.startsWith("/") ? site + affects : site);
        const parameter = oneLine(textOf(item, "Parameter"));
        const sent = child(item, "TechnicalDetails");
        issues.add(`acunetix:${name.toLowerCase()}`, {
          severity,
          where: [where],
          evidence: [{
            caption: parameter ? `${where} (${parameter})` : where,
            text: htmlText(textOf(item, "Details")),
            request: textOf(sent, "Request"),
            response: textOf(sent, "Response"),
          }],
        }, () => ({
          title: name,
          description: [textOf(item, "Description"), textOf(item, "DetailedInformation")].map(htmlText).filter(Boolean).join("\n\n"),
          impact: htmlText(textOf(item, "Impact")),
          recommendation: htmlText(textOf(item, "Recommendation")),
          cwe: cweOf(xmlText(all(item, "CWEList", "CWE")[0]) || textOf(item, "CWE")),
          cvss: ["CVSS4", "CVSS3"].map((v) => vectorOf(textOf(child(item, v), "Descriptor"))).find(Boolean),
          references: [...cveLinks([name, ...all(item, "CVEList", "CVE").map(words)].join(" ")), ...webLinks(all(item, "References", "Reference").map((r) => textOf(r, "URL"))), ...htmlLinks(textOf(item, "Recommendation"))],
        }));
      }
    }
  }
  if (!items) issues.warn("The scan has no results.");
  issues.leave(left.informational, "informational result", "include informational issues to import them");
  issues.leave(left.falsePositive, "result", "marked as false positive in Acunetix");
  issues.leave(left.broken, "result", "its name or severity couldn't be read");
  return issues.result();
};

/** The text of an element and of everything in it. */
const words = (node: XmlNode): string => (typeof node === "string" ? node : [xmlText(node), ...Object.values(node).flatMap((v) => (Array.isArray(v) ? v.map(words) : []))].join(" "));
