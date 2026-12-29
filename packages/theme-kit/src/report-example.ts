import type { ReportFile } from "./report-file";
import { schemaAddress } from "./schemas";

/** A report file that shows what one can have. */
export const REPORT_EXAMPLE: ReportFile = {
  $schema: schemaAddress("report"),
  title: "Payment platform",
  subtitle: "Web application penetration test",
  language: "en",
  customer: "Kelpie Pay",
  author: "Fjellvakt Security",
  reference: "PT-26-017",
  version: "1.0",
  date: "2026-12-11",
  label: "confidential",
  team: [{ name: "Kari Nordmann", role: "Lead tester", organisation: "Fjellvakt Security" }],
  systems: [{ key: "PAY", name: "Payment platform", criticality: "critical", owner: "Maria Haugen" }],
  scope: [
    { kind: "url", value: "https://pay.kelpie.example", system: "Payment platform" },
    { kind: "domain", value: "*.partner.example", inScope: false, notes: "Belongs to a partner" },
  ],
  findings: [
    {
      title: "Any customer can read the receipts of others",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
      cwe: "639",
      owasp: "A01:2021",
      system: "Payment platform",
      affected: ["https://pay.kelpie.example/api/receipts/{id}"],
      description: "The number in the address decides which receipt is sent. **Nothing checks whose it is.**",
      impact: "Names, amounts and the last four digits of cards, for every customer.",
      steps: "1. Sign in as an ordinary customer.\n2. Open a receipt and change the number in the address.",
      recommendation: "- Look the receipt up together with the customer who is signed in.\n- Test it with two accounts.",
      references: ["https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html"],
      evidence: [{ caption: "Somebody else's receipt", request: "GET /api/receipts/10433 HTTP/1.1\nHost: pay.kelpie.example", response: 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{ "customer": "Ola Nordmann", "amount": 1290 }' }],
    },
    { title: "The server says which version it runs", severity: "info", description: "The header `Server` has the name and version of the web server.", recommendation: "Leave the header out." },
  ],
  sections: [
    { title: "Executive summary", role: "executive-summary", content: ["The platform is well built. One weakness needs attention **this week**.", { component: "severity-summary" }] },
    { title: "Scope", role: "scope", content: [{ component: "scope-table" }] },
    { title: "Findings", role: "findings", content: [{ component: "findings-table" }, { component: "finding-details" }] },
  ],
};
