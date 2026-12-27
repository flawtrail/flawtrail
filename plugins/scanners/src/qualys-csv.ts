import { csvTable } from "./csv.ts";
import { htmlLinks, htmlText } from "./html.ts";
import { cveLinks, oneLine, place, vectorOf } from "./issues.ts";
import { kindOf, type QualysResult, seen } from "./qualys-result.ts";

// Scan results and reports of Qualys as CSV: some lines about the scan, and then
// one line for each problem of each host. There is no public list of the
// columns, and reports let you choose them, so only the QID and title have to
// be there.

export function* fromCsv(text: string): Generator<QualysResult> {
  const table = csvTable(text, "QID", "Title");
  if (!table) throw new Error("There is no list of results in this file. Download the scan results from Qualys as CSV or XML, with their details.");
  if (!table.columns.includes("SEVERITY")) throw new Error("The column Severity is missing in this file. Include the details of the vulnerabilities in the report.");
  for (const cell of table.rows) {
    const qid = cell("QID");
    // Hosts that didn't answer have a line without a QID, and a file can have its header again.
    if (!qid || qid.toUpperCase() === "QID") continue;
    const port = cell("PORT");
    const cvss = cell("CVSS4 BASE", "CVSS4.0 BASE") || cell("CVSS3.1 BASE", "CVSS3 BASE");
    const exploits = cell("EXPLOITABILITY");
    yield {
      qid,
      level: Number(cell("SEVERITY")),
      kind: /^fixed$/i.test(cell("VULN STATUS")) ? "settled" : kindOf(cell("TYPE")),
      where: place(cell("IP"), port && `${port}/${cell("PROTOCOL") || "tcp"}`, cell("FQDN") || cell("DNS")),
      notes: [cvss ? `CVSS: ${cvss}` : cell("CVSS BASE") && `CVSS 2: ${cell("CVSS BASE")}`, cell("INSTANCE") && `Instance: ${cell("INSTANCE")}`],
      seen: seen(cell("RESULTS")),
      about: () => ({
        title: oneLine(htmlText(cell("TITLE"))),
        description: [htmlText(cell("THREAT")), exploits && "Public exploits are known."].filter(Boolean).join("\n\n"),
        impact: htmlText(cell("IMPACT")),
        recommendation: htmlText(cell("SOLUTION")),
        cvss: vectorOf(cvss),
        references: [...cveLinks(cell("CVE ID")), ...htmlLinks(cell("SOLUTION"))],
      }),
    };
  }
}
