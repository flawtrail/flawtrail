import type { Severity } from "../severity";
import { htmlToText, richText } from "./html";
import { Group, joinDocs, base64Text, cweOf, finish, hostOf, hrefs } from "./util";
import { ImportError, type ImportConfidence, type ImportOptions, type ImportResult } from "./types";
import { trimEndOf } from "../../trim";
import { arr, attr, obj, parseXml, textOf } from "./xml";

// Burp Suite "Report issues" XML. Burp writes one <issue> per issue type and
// location. We group by issue type per host: one proposed finding for "SQL
// injection on https://portal.example.com" listing every affected path, which
// is how a pentest report presents it. Burp's general background text becomes
// the description; the location-specific detail goes with each instance's
// evidence (or into the description when there is only one).

const SEVERITY: Record<string, Severity> = { high: "high", medium: "medium", low: "low", information: "info", info: "info" };
/** What Burp calls every issue that an extension made, whatever it is about. */
const BY_EXTENSION = "134217728";
const CONFIDENCE: Record<string, ImportConfidence> = { certain: "certain", firm: "firm", tentative: "tentative" };

interface Instance {
  location: string;
  detailHtml: string;
  remediationDetailHtml: string;
  pairs: { request: string; response: string }[];
}

export function parseBurp(text: string, opts: ImportOptions): ImportResult {
  const { root, doc } = parseXml(text, "Burp Suite export");
  if (root !== "issues") throw new ImportError("This doesn't look like a Burp Suite XML export (it should start with <issues>).");
  const issues = arr(obj(doc.issues).issue);
  const warnings: string[] = [];
  let skipped = 0;
  const groups = new Map<string, { g: Group; background: string; remediation: string; instances: Instance[] }>();

  for (const raw of issues) {
    const issue = obj(raw);
    const severityText = textOf(issue.severity).trim().toLowerCase();
    if (severityText === "false positive") {
      skipped++;
      continue;
    }
    const severity = SEVERITY[severityText];
    const name = textOf(issue.name).trim();
    if (!severity || !name) {
      skipped++;
      continue;
    }
    const host = textOf(issue.host).trim();
    const hostKey = host ? hostOf(host) : attr(issue.host, "ip");
    const typeId = textOf(issue.type).trim();
    const type = typeId === BY_EXTENSION ? `${typeId} ${name}` : typeId || name;
    const key = `${type}|${hostKey}`;
    let entry = groups.get(key);
    if (!entry) {
      const g = new Group(type, hostKey);
      g.title = name;
      entry = { g, background: textOf(issue.issueBackground), remediation: textOf(issue.remediationBackground), instances: [] };
      const classifications = textOf(issue.vulnerabilityClassifications);
      g.cwe = cweOf(/CWE-\d+/i.exec(classifications)?.[0] ?? "");
      g.references.push(...hrefs(textOf(issue.references)));
      groups.set(key, entry);
    }
    entry.g.rate(severity, CONFIDENCE[textOf(issue.confidence).trim().toLowerCase()] ?? null);
    const path = textOf(issue.location).trim() || textOf(issue.path).trim();
    const location = host ? `${trimEndOf(host, "/")}${path.startsWith("/") || !path ? "" : " "}${path}` : path;
    entry.g.addAffected(location);
    const pairs = arr(issue.requestresponse).map((rr) => {
      const o = obj(rr);
      const decode = (v: unknown) => (attr(v, "base64") === "true" ? base64Text(textOf(v)) : textOf(v));
      return { request: decode(arr(o.request)[0]), response: decode(arr(o.response)[0]) };
    });
    entry.instances.push({ location, detailHtml: textOf(issue.issueDetail), remediationDetailHtml: textOf(issue.remediationDetail), pairs });
  }

  for (const { g, background, remediation, instances } of groups.values()) {
    const single = instances.length === 1 ? instances[0]! : null;
    g.description = joinDocs(richText(background, "html"), single ? richText(single.detailHtml, "html") : null);
    g.recommendation = joinDocs(richText(remediation, "html"), single ? richText(single.remediationDetailHtml, "html") : null);
    for (const inst of instances) {
      const note = single ? "" : htmlToText(inst.detailHtml);
      if (inst.pairs.length) {
        inst.pairs.forEach((pair, k) => g.addEvidence({ kind: "http", caption: inst.pairs.length > 1 ? `${inst.location} (${k + 1})` : inst.location, request: pair.request, response: pair.response, body: k === 0 ? note : "" }));
      } else if (note) {
        g.addEvidence({ kind: "text", caption: inst.location, body: note });
      }
    }
  }
  if (!issues.length) warnings.push("The export contains no issues.");
  return finish("burp", [...groups.values()].map((e) => e.g), opts, skipped, warnings);
}
