import { b, callout, cmp, code, doc, link, p, ul } from "./build";
import type { DocNode, DocumentMeta } from "./document";
import type { AskedField } from "./fields";
import { asPrinted, composeReport, type ReportData, type ReportFinding } from "./report";

// A short, realistic pentest report that exercises every part of a theme:
// cover, contents, narrative, the generated tables, finding details with
// evidence. The theme designer previews it; Storybook and tests render it.

export const SAMPLE_META: Partial<DocumentMeta> = {
  title: "Customer portal",
  subtitle: "Web application penetration test",
  reference: "PT-26-011",
  versionLabel: "1.0",
  author: "Security team",
  customer: "Fjellnett",
  date: "2026-11-20",
  label: "confidential",
  language: "en",
  status: "draft",
};

const finding = (f: Partial<ReportFinding> & Pick<ReportFinding, "id" | "number" | "title" | "severity">): ReportFinding => ({
  ref: `F-${String(f.number).padStart(2, "0")}`,
  cvss: null,
  cwe: "",
  owasp: "",
  system: "Customer portal",
  affected: [],
  description: null,
  impact: null,
  steps: null,
  recommendation: null,
  references: [],
  evidence: [],
  status: null,
  retest: null,
  ...f,
});

export const SAMPLE_REPORT_DATA: ReportData = {
  engagement: {
    code: "PT-26-011",
    title: "Customer portal",
    type: "Web application",
    startDate: "2026-11-02",
    endDate: "2026-11-13",
    vendor: "",
    lead: "Kari Nordmann",
    customer: "Fjellnett",
  },
  team: [
    { name: "Kari Nordmann", role: "Lead", organisation: "Security team" },
    { name: "Jonas Berg", role: "Tester", organisation: "Security team" },
  ],
  systems: [{ key: "PORTAL", name: "Customer portal", criticality: "high", owner: "Maria Haugen" }],
  scope: [
    { kind: "url", value: "https://minside.example.com", notes: "Production, two test customers provided", inScope: true, system: "Customer portal" },
    { kind: "api", value: "https://minside.example.com/api/v3", notes: "Backend for the portal and the app", inScope: true, system: "Customer portal" },
    { kind: "domain", value: "*.payments.example.com", notes: "Owned by the payment provider", inScope: false, system: "" },
  ],
  findings: [
    finding({
      id: "s1",
      number: 1,
      title: "Invoices of other customers readable by changing the invoice id",
      severity: "high",
      cvss: { version: "3.1", vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", score: 6.5 },
      cwe: "639",
      owasp: "A01:2021",
      affected: ["GET /api/v3/invoices/{id}/pdf"],
      description: doc(
        p("The endpoint that returns invoice PDFs checks that the caller is signed in, but not that the invoice belongs to them. Invoice ids are sequential, so any customer can download every other customer's invoices."),
      ),
      impact: doc(p("Names, addresses, consumption and payment history of all ", b("312 000"), " customers can be collected in a few hours by one signed-in customer.")),
      steps: doc(
        p("Sign in as test customer A and open an invoice, then request a neighbouring id:"),
        code("http", "GET /api/v3/invoices/88123412/pdf HTTP/1.1\nHost: minside.example.com\nAuthorization: Bearer <customer A>"),
        p("The response is customer B's invoice."),
      ),
      recommendation: doc(
        ul("Look the invoice up through the signed-in customer (WHERE customer_id = :me), never by id alone.", "Return 404 for invoices of other customers so ids can't be probed.", "Add a test that requests another customer's invoice for every object endpoint."),
      ),
      references: ["https://owasp.org/Top10/A01_2021-Broken_Access_Control/"],
      evidence: [
        {
          id: "e1",
          kind: "http",
          caption: "Customer A receives customer B's invoice",
          assetId: null,
          request: "GET /api/v3/invoices/88123412/pdf HTTP/1.1\nHost: minside.example.com\nAuthorization: Bearer eyJhbGciOi…",
          response: "HTTP/1.1 200 OK\nContent-Type: application/pdf\nContent-Disposition: inline; filename=\"faktura-88123412.pdf\"",
          body: "",
        },
      ],
    }),
    finding({
      id: "s2",
      number: 2,
      title: "Password reset tokens never expire",
      severity: "medium",
      cvss: { version: "3.1", vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:H/A:N", score: 6.8 },
      cwe: "640",
      owasp: "A07:2021",
      affected: ["POST /api/v3/auth/reset"],
      description: doc(p("Reset links stay valid until used, even after the password has been changed another way or a newer link was requested.")),
      impact: doc(p("A reset email that leaks through a forwarded mailbox, a shared device or a mail archive gives access to the account weeks later.")),
      steps: doc(p("Request a reset link, wait 30 days, change the password through the profile page, then open the old link. It still sets a new password.")),
      recommendation: doc(p("Expire reset tokens after 30 minutes, after first use, and whenever the password changes or a new token is issued.")),
    }),
    finding({
      id: "s3",
      number: 3,
      title: "Session cookie without the SameSite attribute",
      severity: "low",
      cvss: { version: "3.1", vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:N/I:L/A:N", score: 3.1 },
      cwe: "1275",
      owasp: "A05:2021",
      affected: ["https://minside.example.com"],
      description: doc(p("The session cookie is Secure and HttpOnly but has no SameSite attribute, so older browsers send it on cross-site requests.")),
      impact: doc(p("Raises the impact of any future cross-site request forgery weakness.")),
      steps: doc(p("Inspect the Set-Cookie header after signing in.")),
      recommendation: doc(p("Set SameSite=Lax on the session cookie.")),
    }),
    finding({
      id: "s4",
      number: 4,
      title: "Detailed version banner in error pages",
      severity: "info",
      affected: ["https://minside.example.com/404"],
      description: doc(p("Error pages name the application server and its exact version.")),
      recommendation: doc(p("Use a generic error page.")),
    }),
  ],
  attackPaths: [
    {
      id: "a1",
      title: "From a forwarded email to every customer's invoices",
      severity: "critical",
      outcome: "Names, addresses and payment history of all 312 000 customers",
      steps: [
        { title: "Sign in with a reset link from an old email", text: "A customer forwarded their mailbox to a shared one at work. A reset link in it, 47 days old, still set a new password.", findingId: "s2" },
        { title: "", text: "From that one account, 200 invoices of other customers were fetched in a minute by counting up. No alarm went off.", findingId: "s1" },
      ],
    },
  ],
  sla: { critical: 7, high: 30, medium: 90, low: 180, info: null },
  activity: {
    entries: [
      { start: "2026-11-02T08:10:00Z", end: "2026-11-02T09:05:00Z", who: "Aisha Rahman", tool: "nmap", target: "minside.example.com", source: "203.0.113.24", outcome: "443 only", command: "nmap -sV -Pn minside.example.com", tags: ["recon"] },
      { start: "2026-11-02T12:30:00Z", end: "2026-11-02T14:00:00Z", who: "Aisha Rahman", tool: "ffuf", target: "https://minside.example.com", source: "203.0.113.24", outcome: "Nothing new", command: "ffuf -u https://minside.example.com/FUZZ -w words.txt -rate 10", tags: ["web"] },
      { start: "2026-11-04T09:15:00Z", end: null, who: "Jonas Berg", tool: "Burp Repeater", target: "https://minside.example.com/api/invoices", source: "203.0.113.25", outcome: "Invoices of other customers", command: "GET /api/invoices/104522 HTTP/1.1", tags: [] },
    ],
    more: 0,
  },
};

export const SAMPLE_SECTIONS: { id: string; title: string; content: DocNode }[] = [
  {
    id: "summary",
    title: "Executive summary",
    content: doc(
      p("The customer portal is in good shape overall, but one problem needs fixing before anything else: ", b("any signed-in customer can download every other customer's invoices"), " by changing a number in the address. We recommend fixing it this week and checking the server logs for signs that it was used."),
      cmp("severity-summary", {}),
      callout("info", "The testers had two ordinary customer accounts and no knowledge of the source code."),
    ),
  },
  {
    id: "scope",
    title: "Scope and approach",
    content: doc(
      p("The test ran from 2 to 13 November 2026 against production, following the ", link("OWASP Web Security Testing Guide", "https://owasp.org/www-project-web-security-testing-guide/"), "."),
      cmp("scope-table", {}),
    ),
  },
  { id: "overview", title: "Summary of findings", content: doc(cmp("findings-table", {})) },
  { id: "paths", title: "Attack paths", content: doc(cmp("attack-paths", {})) },
  { id: "findings", title: "Findings", content: doc(cmp("finding-details", {})) },
  { id: "ratings", title: "Severity ratings", content: doc(cmp("severity-scale", {})) },
];

export const SAMPLE_DOCUMENT: DocNode = composeReport(SAMPLE_SECTIONS, SAMPLE_REPORT_DATA);
/** Made-up data with something in every field that a theme asks for. */
export function withAskedFields(data: ReportData, { findingFields: asked }: { findingFields: AskedField[] }, lang = "en"): ReportData {
  if (!asked.length) return data;
  const value = (f: AskedField, i: number) => ({ text: lang === "nb" ? "Et eksempel" : "Example", number: i + 1, date: `2026-11-${String(4 + (i % 26)).padStart(2, "0")}`, select: f.options[i % f.options.length], boolean: i % 2 === 0, url: "https://example.com" })[f.type];
  return { ...data, findings: data.findings.map((f, i) => ({ ...f, fields: asked.flatMap((a) => asPrinted(a, value(a, i), lang) ?? []) })) };
}
export const sampleReport = (theme: { findingFields: AskedField[] }): ReportData => withAskedFields(SAMPLE_REPORT_DATA, theme);
/** Enough of it to tell themes apart: the summary and the table of findings. */
export const SAMPLE_BRIEF: DocNode = composeReport(SAMPLE_SECTIONS.filter((s) => s.id === "summary" || s.id === "overview"), SAMPLE_REPORT_DATA);
