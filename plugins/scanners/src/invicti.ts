import { xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { htmlLinks, htmlText } from "./html.ts";
import { cveLinks, cweOf, type Evidence, type Importer, Issues, oneLine, page, type Severity, vectorOf } from "./issues.ts";
import { readXml } from "./xml.ts";

// Invicti, which was called Netsparker: the vulnerabilities as XML. Invicti
// Standard (<netsparker>, <invicti>) and Invicti Enterprise and Acunetix 360
// (<…-enterprise>, <acunetix-360>) use other names for the same things:
// remedyReferences and remedy-references. They are read as one.
//
// Format: https://docs.invicti.com/ie-is/custom-reports-invicti has the start of
// it. The rest follows what the open source readers of it use.

const ROOTS = ["netsparker", "netsparker-enterprise", "netsparker-cloud", "invicti", "invicti-enterprise", "acunetix-360"];
const SEVERITIES = new Map<string, Severity>([["critical", "critical"], ["high", "high"], ["medium", "medium"], ["low", "low"], ["bestpractice", "info"], ["information", "info"], ["informational", "info"]]);
/** What somebody decided about it in Invicti. "Fixed (Unconfirmed)" is only what a developer says, so that one stays. */
const SETTLED = /fixed[ (]*confirmed|false ?positive|accepted ?risk|ignored/i;

export const invicti: Importer = ({ text, includeInformational }, flawtrail) => {
  const doc = readXml(flawtrail, text);
  const root = ROOTS.map((name) => doc[name]?.[0]).find((r) => r !== undefined);
  if (root === undefined) throw new Error("This isn't an Invicti or Netsparker file. Export the vulnerabilities as XML.");
  const issues = new Issues();
  const left = { broken: 0, informational: 0, settled: 0 };
  const list = [...many(root, "vulnerability"), ...many(one(root, "vulnerabilities"), "vulnerability")];
  for (const v of list) {
    const type = word(v, "type");
    const name = oneLine(htmlText(word(v, "name") || word(v, "title")) || type.replace(/(?<=[a-z\d])(?=[A-Z])/g, " "));
    const severity = SEVERITIES.get(word(v, "severity").toLowerCase().replace(/\s/g, ""));
    const confirmed = /^true$/i.test(word(v, "confirmed"));
    if (SETTLED.test(word(v, "state"))) left.settled++;
    else if (!name || !severity) left.broken++;
    else if (severity === "info" && !includeInformational) left.informational++;
    else {
      const where = page(word(v, "url"));
      issues.add(`invicti:${(type || name).toLowerCase()}`, { severity, confidence: confirmed ? undefined : "tentative", where: [where], evidence: [evidence(v, where, confirmed)] }, () => ({
        title: name,
        description: [htmlText(word(v, "description")), knownVulnerabilities(v)].filter(Boolean).join("\n\n"),
        impact: htmlText(word(v, "impact")),
        recommendation: [word(v, "actionstotake", "remedialactions"), word(v, "remedy", "remedialprocedure")].map(htmlText).filter(Boolean).join("\n\n"),
        cwe: cweOf(word(one(v, "classification"), "cwe")),
        cvss: vector(one(v, "classification")),
        references: [...cveLinks(knownVulnerabilities(v)), ...htmlLinks([word(v, "externalreferences"), word(v, "remedyreferences")].join(" "))],
      }));
    }
  }
  if (!list.length) issues.warn("The file has no vulnerabilities.");
  issues.leave(left.informational, "result", "“Best practice” and “Information” in Invicti. Include informational issues to import them");
  issues.leave(left.settled, "result", "fixed, accepted, ignored or a false positive in Invicti");
  issues.leave(left.broken, "result", "its name or severity couldn't be read");
  return issues.result();
};

function evidence(v: XmlNode, where: string, confirmed: boolean): Evidence {
  const parameter = oneLine(word(v, "vulnerableparameter"));
  const certainty = word(v, "certainty");
  const more = [...many(one(v, "extrainformation"), "info"), ...many(one(v, "proofs"), "proof")].map((i) => {
    const label = word(i, "name");
    const value = htmlText(word(i, "value") || xmlText(i));
    return label && value ? `${oneLine(label)}: ${value}` : value || label;
  });
  return {
    caption: parameter ? `${where} (${parameter})` : where,
    text: [
      confirmed ? "Confirmed by Invicti." : `Not confirmed by Invicti${certainty && ` (${certainty}% sure)`}. Check it by hand.`,
      parameter && `Parameter: ${parameter}${word(v, "vulnerableparametertype") && ` (${word(v, "vulnerableparametertype")})`}`,
      ...more,
    ].filter(Boolean).join("\n"),
    request: word(v, "rawrequest") || word(one(v, "httprequest"), "content"),
    response: word(v, "rawresponse") || word(one(v, "httpresponse"), "content"),
  };
}

/** What is known about the version of a product that Invicti found. */
function knownVulnerabilities(v: XmlNode): string {
  const list = many(one(v, "knownvulnerabilities"), "knownvulnerability").map((k) => oneLine(htmlText(word(k, "title") || word(k, "name")))).filter(Boolean);
  return list.length ? `Known vulnerabilities of this version:\n\n${list.slice(0, 20).map((t) => `- ${t}`).join("\n")}${list.length > 20 ? `\n- and ${list.length - 20} more` : ""}` : "";
}

/** There can be one for each version of CVSS, as CVSS, CVSS31 and so on. The newest counts. */
function vector(classification: XmlNode | undefined): string | undefined {
  if (!classification || typeof classification === "string") return;
  const found = Object.keys(classification).filter((k) => /^cvss/i.test(k)).flatMap((k) => many(classification, plain(k))).map((c) => vectorOf(word(c, "vector")));
  return found.filter((v) => v !== undefined).sort().at(-1);
}

// ── One name for remedyReferences and remedy-references ──

const plain = (name: string) => name.replace(/[-_@]/g, "").toLowerCase();
function many(node: XmlNode | undefined, name: string): XmlNode[] {
  if (!node || typeof node === "string") return [];
  return Object.entries(node).flatMap(([k, v]) => (Array.isArray(v) && plain(k) === name ? v : []));
}
const one = (node: XmlNode | undefined, name: string): XmlNode | undefined => many(node, name)[0];
/** The text of the first of these that has any, as an attribute or an element. */
function word(node: XmlNode | undefined, ...names: string[]): string {
  for (const name of names) {
    const attribute = node && typeof node === "object" ? node[`@${name}`] : undefined;
    const text = (typeof attribute === "string" ? attribute : xmlText(one(node, name))).trim();
    if (text) return text;
  }
  return "";
}
