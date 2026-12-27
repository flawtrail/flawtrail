import { xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { adviceFor } from "./pingcastle-rules.ts";
import { type Importer, Issues, oneLine, pages, type Severity } from "./issues.ts";
import { all, readXml, textOf } from "./xml.ts";

// PingCastle: the XML file that the health check writes next to its HTML report.
// It has the rules that a domain breaks, with points and what was found, but not
// their explanation. That is only in the HTML, so the texts here are our own.
//
// Format: Healthcheck/HealthcheckData.cs in https://github.com/netwrix/pingcastle

const RULE_LIST = "https://www.pingcastle.com/PingCastleFiles/ad_hc_rules_list.html";
const CATEGORIES: Record<string, string> = { StaleObjects: "stale objects", PrivilegedAccounts: "privileged accounts", Trusts: "trusts", Anomalies: "anomalies" };
/** Its details are the names and the passwords themselves, in clear text. */
const PASSWORDS = "A-PwdGPO";

/** The legend of PingCastle's own report: more than 30 points is a major risk, 0 is good to know. */
const severityOfPoints = (points: number): Severity => (points > 30 ? "high" : points >= 10 ? "medium" : points > 0 ? "low" : "info");

export const pingcastle: Importer = ({ text, includeInformational }, flawtrail) => {
  const data = readXml(flawtrail, text).HealthcheckData?.[0];
  if (data === undefined) throw new Error("This isn't a report of PingCastle that can be read. Import the file ad_hc_….xml of a health check. An encrypted one has to be decrypted by PingCastle first.");
  const domain = oneLine(textOf(data, "DomainFQDN"));
  const rules = all(data, "RiskRules");
  if (!domain || !rules.length) throw new Error("The rules are missing in this report. Run the health check again with --level Full, and import the new XML file.");

  const issues = new Issues();
  const left = { broken: 0, informational: 0 };
  for (const r of rules.flatMap((list) => all(list, "HealthcheckRiskRule"))) {
    const id = textOf(r, "RiskId");
    const points = parseInt(textOf(r, "Points"), 10);
    if (!/^[A-Z]-[\w.-]{1,80}$/.test(id) || !Number.isFinite(points)) {
      left.broken++;
      continue;
    }
    const severity = severityOfPoints(points);
    if (severity === "info" && !includeInformational) {
      left.informational++;
      continue;
    }
    const rationale = textOf(r, "Rationale");
    const details = id === PASSWORDS ? policies(data) : all(r, "Details", "string").map((d) => oneLine(xmlText(d), 1000)).filter(Boolean);
    const category = CATEGORIES[textOf(r, "Category")];
    const head = [`${id}: ${rationale}`, `Points: ${points}${category ? ` (${category})` : ""}`, id === PASSWORDS && "PingCastle found the passwords too. They weren't imported."].filter(Boolean).join("\n");
    issues.add(`pingcastle:${id}`, { severity, where: [domain], evidence: pages(domain, [`${head}\n`, ...details]) }, () => {
      const known = adviceFor(id);
      return {
        title: known?.title ?? (oneLine(rationale, 200) || `PingCastle rule ${id}`),
        description: `${known?.description ?? "PingCastle found this in the domain. The evidence says what it saw."}\n\nPingCastle rule ${id}. Its report as HTML explains the rule in full.`,
        recommendation: known?.recommendation ?? `Look up ${id} in the HTML report of PingCastle, or in its list of rules. Both say how to solve it.`,
        cwe: known?.cwe,
        references: [...(known?.references ?? []), RULE_LIST],
      };
    });
  }
  issues.leave(left.informational, "rule", "0 points, for information only. Include informational issues to import them");
  issues.leave(left.broken, "rule", "its id or points couldn't be read");
  return issues.result();
};

/** Where passwords are in group policies, and for which account. Not the passwords. */
const policies = (data: XmlNode): string[] =>
  [...new Set(all(data, "GPPPassword", "GPPPassword").map((p) => oneLine([textOf(p, "GPOName") && `Policy: ${textOf(p, "GPOName")}`, textOf(p, "UserName") && `user: ${textOf(p, "UserName")}`].filter(Boolean).join(", "))).filter(Boolean))];
