import { SAMPLE_REPORT_DATA, build, type ReportData, type ReportFinding } from "@flawtrail/core";

// A finding far longer than one page: long narrative, a long numbered list,
// a long code block and a long HTTP response. Used to check that findings
// break across pages instead of being moved whole or clipped.

const { b, code, doc, ol, p, ul } = build;

const users = Array.from({ length: 24 }, (_, i) => {
  const n = String(i + 1).padStart(3, "0");
  return `    { "id": "cus_7f3a${n}", "email": "customer${n}@example.com", "role": "${i === 0 ? "admin" : "customer"}", "mfa": ${i % 3 === 0}, "created": "2025-0${(i % 9) + 1}-1${i % 9}T08:1${i % 6}:00Z" }`;
});
const response = ["HTTP/1.1 200 OK", "Content-Type: application/json; charset=utf-8", "Cache-Control: no-store", "", "{", '  "data": [', users.join(",\n"), "  ],", '  "page": 1,', '  "pageSize": 25,', '  "total": 312004', "}"].join("\n");

const paragraphs = [
  "The profile endpoint accepts a JSON body and copies every property in it onto the customer record before saving. The list of properties a customer may change is not checked on the server, so fields that only the back office should set — role, credit limit, verification state — can be changed by the customer themself.",
  "Setting role to admin gives the session administrator rights at the next token refresh. The administrator API then answers requests for any customer, lists every account, and allows changes to payment details and meter assignments.",
  "The web client never sends these fields, which is why the problem has not shown up in normal use. Any HTTP client can, and the field names are visible in the API's own responses.",
];

export const LONG_FINDING: ReportFinding = {
  id: "long",
  ref: "F-05",
  number: 5,
  title: "Mass assignment in the profile API lets a customer become an administrator",
  severity: "critical",
  cvss: { version: "3.1", vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:L", score: 9.9 },
  cwe: "915",
  owasp: "API3:2023",
  system: "Customer portal",
  affected: ["PATCH /api/v3/customers/me", "GET /api/v3/admin/customers", "PUT /api/v3/admin/customers/{id}/payment"],
  description: doc(...paragraphs.map((t) => p(t)), p("The same pattern exists in ", b("four other endpoints"), " that use the shared update helper.")),
  impact: doc(
    p("Any customer can take over the administrator role and with it:"),
    ul(
      "read the name, address, consumption and payment history of all 312 000 customers;",
      "change the bank account that refunds are paid to, for any customer;",
      "move meters between customers, so one household is billed for another's use;",
      "create further administrator accounts that survive a password reset of the first.",
    ),
    p("No unusual behaviour is needed from the attacker beyond a single crafted request, and nothing in the current logging would distinguish it from an ordinary profile update."),
  ),
  steps: doc(
    ol(
      "Sign in as test customer A in a browser and open the profile page.",
      "Copy the bearer token from the Authorization header of any API request.",
      "Send the request below, which adds the role property to an ordinary profile update.",
      "Refresh the access token by reloading the page; the new token carries the admin role.",
      "Request the administrator customer list; it returns every customer.",
      "Request customer B's payment details through the administrator API and change the account number.",
      "Sign in as customer B and confirm the refund account has changed.",
      "Repeat with each of the four other endpoints listed under Affected.",
      "Reset customer A's password and confirm the admin role is kept.",
      "Restore test customer A's role through the back office (done with the system owner present).",
    ),
    code(
      "http",
      [
        "PATCH /api/v3/customers/me HTTP/1.1",
        "Host: minside.example.com",
        "Authorization: Bearer <customer A>",
        "Content-Type: application/json",
        "",
        "{",
        '  "phone": "+47 400 00 000",',
        '  "role": "admin"',
        "}",
      ].join("\n"),
    ),
    ...paragraphs.map((t) => p(t)),
  ),
  recommendation: doc(
    p("Decide on the server which properties each caller may change, and copy only those."),
    ul(
      "Replace the shared update helper with explicit update models per endpoint (an allow-list, not a deny-list).",
      "Reject requests that contain properties the caller may not set, and log them.",
      "Issue tokens from the stored role only after re-checking it against the back-office source of truth.",
      "Add an automated test per endpoint that tries to set role, creditLimit and verified.",
    ),
    p("Until the fix is deployed, block requests whose body contains role, creditLimit or verified at the API gateway."),
  ),
  references: ["https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/", "https://cwe.mitre.org/data/definitions/915.html"],
  evidence: [
    { id: "ev1", kind: "http", caption: "The administrator customer list, read with customer A's upgraded token", assetId: null, request: "GET /api/v3/admin/customers?page=1 HTTP/1.1\nHost: minside.example.com\nAuthorization: Bearer <customer A, after refresh>", response, body: "" },
    { id: "ev2", kind: "text", caption: "Token claims before and after the refresh", assetId: null, request: "", response: "", body: '{ "sub": "cus_7f3a001", "role": "customer", "exp": 1765372800 }\n{ "sub": "cus_7f3a001", "role": "admin", "exp": 1765376400 }' },
  ],
  status: null,
  retest: null,
};

export const LONG_REPORT: ReportData = { ...SAMPLE_REPORT_DATA, findings: [LONG_FINDING, ...SAMPLE_REPORT_DATA.findings] };
