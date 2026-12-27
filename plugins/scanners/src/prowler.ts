import { Checks, resourcePlace } from "./cloud.ts";
import { csvTable } from "./csv.ts";
import { type Importer, Issues, oneLine, type Severity, webLinks } from "./issues.ts";
import { at, jsonObjects, str, strings } from "./json.ts";
import { withoutSecrets } from "./secrets.ts";

// Prowler: the results as JSON-OCSF or as CSV, from version 4 on. Every line
// is one check of one resource. The file also has the whole configuration of
// each resource, with passwords in it when somebody left them there. Nothing of
// that is read.
//
// Format: https://docs.prowler.com/user-guide/cli/tutorials/reporting

interface Result {
  check: string;
  status: string;
  muted: boolean;
  severity: string;
  title: string;
  description: string;
  risk: string;
  fix: string;
  links: string[];
  /** What Prowler says about this resource. */
  detail: string;
  id: string;
  name: string;
  region: string;
  account: string;
}

const SEVERITIES = new Map<string, Severity>([["critical", "critical"], ["high", "high"], ["medium", "medium"], ["low", "low"], ["informational", "info"], ["info", "info"]]);

export const prowler: Importer = async ({ files, includeInformational }, flawtrail) => {
  const issues = new Issues();
  const checks = new Checks();
  const left = { broken: 0, muted: 0, informational: 0, manual: 0 };
  let results = 0;

  // The folder of one scan has the same results in both formats.
  const wanted = files.some((f) => /\.json$/i.test(f.name)) ? files.filter((f) => !/\.csv$/i.test(f.name)) : files;
  for (const { name } of wanted) {
    const text = await flawtrail.files.text(name);
    for (const r of text.trimStart().match(/^[[{]/) ? fromJson(text, issues) : fromCsv(text)) {
      results++;
      const severity = SEVERITIES.get(r.severity.toLowerCase());
      if (r.status === "PASS") continue;
      if (r.muted) left.muted++;
      else if (r.status === "MANUAL") left.manual++;
      else if (r.status !== "FAIL" || !r.check || !severity) left.broken++;
      else if (severity === "info" && !includeInformational) left.informational++;
      else {
        const place = resourcePlace(r);
        checks.add(`prowler:${r.check}`, severity, place, oneLine(`${place}: ${withoutSecrets(r.detail)}`, 1000), () => ({
          // Newer titles say how it should be ("Bucket has versioning enabled"), so they need a word in front.
          title: `Check failed: ${plain(r.title) || r.check}`,
          description: [plain(r.description), `Found by the Prowler check ${r.check}. The evidence says for each resource what is wrong.`].filter(Boolean).join("\n\n"),
          impact: plain(r.risk),
          recommendation: plain(r.fix),
          references: webLinks(r.links),
        }));
      }
    }
  }
  if (results === left.broken) throw new Error("There are no results of Prowler in this file. Import the .ocsf.json or .csv file of Prowler 4 or newer, not one from its compliance folder.");

  checks.into(issues);
  issues.leave(left.muted, "result", "muted in Prowler");
  issues.leave(left.informational, "informational result", "include informational issues to import them");
  issues.leave(left.manual, "check", "Prowler can't do them, so somebody has to do them by hand");
  issues.leave(left.broken, "result", "its check, status or severity couldn't be read");
  return issues.result();
};

function* fromJson(text: string, issues: Issues): Generator<Result> {
  for (const o of jsonObjects(text, () => issues.warn("The file stops halfway, so the scan isn't complete. What was there has been read."))) {
    const resource = at(o, "resources", 0);
    yield {
      check: str(at(o, "metadata", "event_code")),
      status: str(o.status_code).toUpperCase(),
      muted: o.status === "Suppressed",
      severity: str(o.severity),
      title: str(at(o, "finding_info", "title")),
      description: str(at(o, "finding_info", "desc")),
      risk: str(o.risk_details),
      fix: str(at(o, "remediation", "desc")),
      links: [...strings(at(o, "remediation", "references")), str(at(o, "unmapped", "related_url")), ...strings(at(o, "unmapped", "additional_urls"))],
      detail: str(o.status_detail) || str(o.message),
      id: str(at(resource, "uid")),
      name: str(at(resource, "name")),
      region: str(at(resource, "region")) || str(at(resource, "namespace")),
      account: str(at(o, "cloud", "account", "uid")),
    };
  }
}

function* fromCsv(text: string): Generator<Result> {
  for (const cell of csvTable(text, "CHECK_ID", "CHECK_TITLE")?.rows ?? []) {
    yield {
      check: cell("CHECK_ID"),
      status: cell("STATUS").toUpperCase(),
      muted: cell("MUTED").toLowerCase() === "true" || cell("STATUS").toUpperCase() === "MUTED",
      severity: cell("SEVERITY"),
      title: cell("CHECK_TITLE"),
      description: cell("DESCRIPTION"),
      risk: cell("RISK"),
      fix: cell("REMEDIATION_RECOMMENDATION_TEXT"),
      links: [cell("REMEDIATION_RECOMMENDATION_URL"), cell("RELATED_URL"), ...cell("ADDITIONAL_URLS").split("|")],
      detail: cell("STATUS_EXTENDED"),
      // Version 3 has them under other names.
      id: cell("RESOURCE_UID", "RESOURCE_ARN"),
      name: cell("RESOURCE_NAME", "RESOURCE_ID"),
      region: cell("REGION"),
      account: cell("ACCOUNT_UID", "ACCOUNT_ID"),
    };
  }
}

/** Newer versions write in Markdown. Its marks would show up as they are. */
const plain = (text: string) => text.replace(/\*\*|`/g, "").trim();
