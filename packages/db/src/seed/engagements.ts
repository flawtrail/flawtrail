import { build, type DocNode, type SectionRole } from "@flawtrail/core";

// Six engagements at different points of their life: one closed, two
// delivered with remediation under way (one with overdue findings), one in
// QA by a hired consultancy, one being tested right now with AI agents
// proposing findings, and one planned. Days are relative to the seed run
// (negative = in the past), so the demo stays current whenever it is seeded.

const { b, callout, cmp, code, doc, i, ol, p, ul } = build;

export type Who = string;

export interface EvidenceSpec {
  kind: "http" | "text";
  caption: string;
  request?: string;
  response?: string;
  body?: string;
  internal?: boolean;
}

export interface ThreadSpec {
  visibility: "internal" | "shared";
  field?: string;
  quote?: string;
  resolved?: boolean;
  comments: [Who, string, number][];
}

export interface RetestSpec {
  requestedBy: Who;
  requestedAt: number;
  requestNote: string;
  result: "pending" | "passed" | "failed";
  resultNote?: string;
  tester?: Who;
  performedAt?: number;
}

export interface FindingSpec {
  title: string;
  severity: string;
  cvss?: string;
  cwe?: string;
  owasp?: string;
  system: string;
  affected: string[];
  description?: DocNode;
  impact?: DocNode;
  steps?: DocNode;
  recommendation?: DocNode;
  references?: string[];
  tags?: string[];
  state: "triage" | "draft" | "in_review" | "changes_requested" | "ready" | "dismissed";
  source?: "manual" | "template" | "agent" | "import";
  sourceDetail?: string;
  template?: string;
  by: Who;
  assignee?: Who;
  created: number;
  edited?: number;
  exploited?: boolean;
  evidence?: EvidenceSpec[];
  remediation?: {
    status: string;
    /** People, and groups by their key. */
    fixers?: Who[];
    ticket?: string;
    changed: number;
    riskReason?: string;
    riskUntil?: number;
    riskBy?: Who;
    resolved?: number;
  };
  retests?: RetestSpec[];
  threads?: ThreadSpec[];
  /** Mark as a likely duplicate of this finding number (triage). */
  duplicateOf?: number;
}

export interface LogSpec {
  who: Who;
  /** Days from now, and the time of day in UTC. Without a time: that many days ago to the minute. */
  day: number;
  time?: string;
  minutes?: number;
  tool: string;
  command?: string;
  source?: string;
  target?: string;
  account?: string;
  description?: string;
  output?: string;
  outcome?: string;
  tags?: string[];
  finding?: number;
}

export interface EngagementSpec {
  code: string;
  title: string;
  subtitle: string;
  type: string;
  status: string;
  summary: string;
  start: number;
  end: number;
  vendor?: boolean;
  /** Who it is for, when it isn't the organisation itself. */
  customer?: string;
  label: string;
  /** One of the themes that come with Flawtrail, when it isn't printed in the organisation's own. */
  theme?: string;
  members: [Who, string][];
  systems: string[];
  scope: { kind: string; value: string; notes?: string; inScope?: boolean; system?: string }[];
  fields?: Record<string, unknown>;
  created: number;
  delivered?: number;
  closed?: number;
  /** Narrative sections; missing ones come from defaultReportSections(). */
  sections?: { title: string; role: SectionRole | ""; content: DocNode }[];
  findings: FindingSpec[];
  /** How findings work together. A step's `finding` is its number. */
  paths?: { title: string; severity: string; outcome: string; by: Who; at: number; steps: { title?: string; text?: string; finding?: number }[] }[];
  checklists?: { template: string; results: [ref: string, status: string, note?: string, finding?: number][] }[];
  /** `outcome`: of a lead that somebody is done with. */
  notes?: [who: Who, kind: "note" | "agent_log" | "lead", body: string, day: number, outcome?: string][];
  /** The activity log: what was run against which target. */
  log?: LogSpec[];
  imports?: { tool: string; fileName: string; by: Who; at: number; stats: Record<string, number> }[];
}

const http = (request: string, response: string, caption: string): EvidenceSpec => ({ kind: "http", caption, request, response });

// ---------------------------------------------------------------------------
// PT-26-011 Customer portal — delivered, remediation under way

const portal: EngagementSpec = {
  code: "PT-26-011",
  title: "Customer portal",
  subtitle: "Web application penetration test",
  type: "web_app",
  status: "delivered",
  summary: "Grey-box test of Min side, the customer portal, and the API behind it. Two customer accounts, production, WSTG.",
  start: -45,
  end: -34,
  label: "confidential",
  members: [["ingrid", "lead"], ["jonas", "tester"], ["fuzzer", "agent"]],
  systems: ["PORTAL"],
  scope: [
    { kind: "url", value: "https://minside.nordlys.example", notes: "Production. Test customers A (private) and B (business).", system: "PORTAL" },
    { kind: "api", value: "https://minside.nordlys.example/api/v3", notes: "Backend for the portal and the app. OpenAPI document provided.", system: "PORTAL" },
    { kind: "domain", value: "*.payments-provider.example", notes: "Hosted payment page, operated by the payment provider.", inScope: false },
    { kind: "other", value: "Denial of service and load testing", notes: "Excluded by the change approval.", inScope: false },
  ],
  fields: { approach: "Grey box", change_ticket: "CHG-20931", cost_centre: "4410" },
  created: -60,
  delivered: -27,
  sections: [
    {
      title: "Executive summary",
      role: "executive-summary",
      content: doc(
        p(
          "Nordlys Energi asked the security team to test the customer portal before the new invoice archive went live. The portal is generally well built: sign-in, session handling and input handling held up against most of what we tried. ",
          b("One problem needs attention before anything else: any signed-in customer could download every other customer's invoices"),
          " by changing a number in the address. Invoices contain names, addresses, consumption and payment history.",
        ),
        p("We recommend fixing the invoice endpoint first, then the stored cross-site scripting in the delivery note and the password reset tokens. The remaining findings are hardening."),
        cmp("severity-summary", {}),
      ),
    },
    {
      title: "Scope and approach",
      role: "scope",
      content: doc(
        p("The test ran for two weeks against production, following the OWASP Web Security Testing Guide. The testers had two customer accounts, one private and one business, and the API documentation. They had no access to source code or infrastructure."),
        cmp("scope-table", {}),
        callout("warning", p(b("Testing in production. "), "Testing was approved in change CHG-20931. Destructive tests were excluded.")),
      ),
    },
    { title: "Summary of findings", role: "", content: doc(cmp("findings-table", {})) },
    { title: "Findings", role: "findings", content: doc(cmp("finding-details", {})) },
    {
      title: "Severity ratings",
      role: "appendix",
      content: doc(
        p("Each finding is rated with CVSS 3.1 where it applies and then adjusted for the system's role and the data involved. The rating sets the deadline for fixing it."),
        cmp("severity-scale", {}),
      ),
    },
  ],
  findings: [
    {
      title: "Invoices of other customers readable by changing the invoice id",
      severity: "high",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
      cwe: "639",
      owasp: "A01:2021",
      system: "PORTAL",
      affected: ["GET /api/v3/invoices/{id}", "GET /api/v3/invoices/{id}/pdf"],
      template: "Broken object level authorization (IDOR)",
      description: doc(
        p("The endpoints that return invoices check that the caller is signed in, but not that the invoice belongs to them. Invoice ids are sequential numbers, so a signed-in customer can request any other customer's invoice by counting up or down from their own."),
      ),
      impact: doc(
        p("Names, addresses, metering point ids, hourly consumption and payment history of ", b("all 312 000 customers"), " can be collected by one signed-in customer. A script requesting ten invoices a second would download every invoice from the last three years in under a week without tripping any alarm we could observe."),
        p("The CVSS base score is 6.5. We rate the finding High because of the volume and kind of personal data involved."),
      ),
      steps: doc(
        ol(
          "Sign in as test customer A and open the newest invoice. Note its id (88123411).",
          "Request the neighbouring id with customer A's session:",
        ),
        code("http", "GET /api/v3/invoices/88123412/pdf HTTP/1.1\nHost: minside.nordlys.example\nAuthorization: Bearer <customer A>"),
        p("The response is customer B's invoice. The JSON endpoint behaves the same way."),
      ),
      recommendation: doc(
        ul(
          "Look invoices up through the signed-in customer (WHERE customer_id = :me) instead of by id alone. The same pattern appears in the contracts endpoint, which was not vulnerable because it already does this.",
          "Return 404 for invoices that belong to someone else, so ids can't be probed.",
          "Check the access logs for requests to invoices that don't belong to the caller.",
          "Add an automated test that requests another customer's invoice for every endpoint that takes an object id.",
        ),
      ),
      references: ["https://owasp.org/Top10/A01_2021-Broken_Access_Control/", "https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html"],
      state: "ready",
      by: "jonas",
      created: -41,
      exploited: true,
      evidence: [
        http(
          "GET /api/v3/invoices/88123412/pdf HTTP/1.1\nHost: minside.nordlys.example\nAuthorization: Bearer eyJhbGciOiJSUzI1NiIsImtpZCI6Im1pbnNpZGUtMjAyNiJ9…\nAccept: application/pdf",
          "HTTP/1.1 200 OK\nContent-Type: application/pdf\nContent-Length: 48211\nContent-Disposition: inline; filename=\"faktura-88123412.pdf\"\nCache-Control: private, max-age=0",
          "Customer A downloads customer B's invoice",
        ),
        http(
          "GET /api/v3/invoices/88123412 HTTP/1.1\nHost: minside.nordlys.example\nAuthorization: Bearer eyJhbGciOiJSUzI1NiIsImtpZCI6Im1pbnNpZGUtMjAyNiJ9…",
          'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{\n  "id": 88123412,\n  "customerName": "[redacted: customer B]",\n  "address": "[redacted]",\n  "meteringPointId": "707057500012345678",\n  "amount": 2814.50,\n  "period": "2026-10"\n}',
          "The JSON endpoint returns the same data",
        ),
      ],
      remediation: { status: "in_progress", fixers: ["henrik", "ida"], ticket: "PORTAL-412", changed: -20 },
      threads: [
        {
          visibility: "internal",
          field: "impact",
          quote: "We rate the finding High",
          resolved: true,
          comments: [
            ["ingrid", "CVSS says Medium. I'd rate it High because of the volume of personal data. Agree? If so, say why in the impact.", -36],
            ["jonas", "Agree. Added a sentence on the rating.", -36],
          ],
        },
        {
          visibility: "shared",
          comments: [
            ["maria", "We checked the access logs for the last 90 days: apart from your test accounts, nobody requested an invoice that wasn't theirs. The fix is in code review and goes out with the next release.", -18],
            ["jonas", "Good to hear. Request a retest once it's deployed and we'll verify it with both accounts.", -18],
          ],
        },
      ],
    },
    {
      title: "Stored cross-site scripting in the delivery note",
      severity: "medium",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N",
      cwe: "79",
      owasp: "A03:2021",
      system: "PORTAL",
      affected: ["POST /api/v3/orders/{id}/delivery", "https://minside.nordlys.example/bestillinger"],
      template: "Stored cross-site scripting",
      description: doc(
        p("Customers can add a delivery note when they order a smart plug or a charger. The note is stored as written and inserted into the order history page as HTML. Script in the note runs whenever the page is opened."),
      ),
      impact: doc(
        p("A business customer account is shared by several employees. One of them can plant script that runs in the browser of every colleague who opens the order history, and act on their behalf: change the invoice address, add users or read consumption data."),
      ),
      steps: doc(
        ol("Order any product as customer B.", "Set the delivery note to the payload below.", "Open Orders. The script runs."),
        code("html", '<img src=x onerror="alert(document.domain)">'),
      ),
      recommendation: doc(
        ul(
          "Render the note as text. The order history uses v-html for this field only; replace it with normal interpolation.",
          "Add a Content-Security-Policy without 'unsafe-inline' for scripts. The portal already sends a CSP, but it allows inline script.",
        ),
      ),
      references: ["https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html"],
      state: "ready",
      by: "jonas",
      created: -40,
      exploited: true,
      evidence: [
        http(
          'POST /api/v3/orders/55102/delivery HTTP/1.1\nHost: minside.nordlys.example\nContent-Type: application/json\n\n{"note":"<img src=x onerror=\\"alert(document.domain)\\">"}',
          'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"id":55102,"note":"<img src=x onerror=\\"alert(document.domain)\\">"}',
          "The note is stored unchanged",
        ),
      ],
      remediation: { status: "open", fixers: ["portal-devs"], ticket: "PORTAL-415", changed: -27 },
    },
    {
      title: "Password reset tokens never expire",
      severity: "medium",
      cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:H/A:N",
      cwe: "640",
      owasp: "A07:2021",
      system: "PORTAL",
      affected: ["POST /api/v3/auth/reset"],
      description: doc(
        p("Business customers sign in with email and password. Password reset links stay valid until they are used, even after the password has been changed another way or a newer link was requested."),
      ),
      impact: doc(p("A reset email that leaks through a forwarded mailbox, a shared device or a mail archive gives access to the account weeks or months later.")),
      steps: doc(
        ol("Request a reset link for customer B.", "Change the password through the profile page.", "Wait 30 days and open the old link. It still sets a new password."),
      ),
      recommendation: doc(p("Expire reset tokens after 30 minutes, after first use, and whenever the password changes or a new token is issued.")),
      references: ["https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html"],
      state: "ready",
      by: "jonas",
      created: -39,
      remediation: { status: "ready_for_retest", fixers: ["henrik"], ticket: "PORTAL-416", changed: -7 },
      retests: [
        {
          requestedBy: "henrik",
          requestedAt: -7,
          requestNote: "Tokens now expire after 30 minutes and are invalidated on use and on any password change. It's in production now.",
          result: "pending",
        },
      ],
    },
    {
      title: "No rate limiting on business customer sign-in",
      severity: "low",
      cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N",
      cwe: "307",
      owasp: "A07:2021",
      system: "PORTAL",
      affected: ["POST /api/v3/auth/login"],
      template: "Missing rate limiting on authentication",
      description: doc(p("The email and password sign-in for business customers accepted 5 000 attempts against one account in ten minutes without slowing down or locking the account. Private customers sign in with BankID and are not affected.")),
      impact: doc(p("Weak or reused passwords of business customers can be guessed. The impact is limited by the small number of business accounts (about 4 100).")),
      recommendation: doc(p("Slow down repeated failures per account and per source address, and alert on bursts of failed sign-ins.")),
      state: "ready",
      by: "jonas",
      created: -38,
      remediation: { status: "open", changed: -27 },
    },
    {
      title: "Session cookie without the SameSite attribute",
      severity: "low",
      cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:N/I:L/A:N",
      cwe: "1275",
      owasp: "A05:2021",
      system: "PORTAL",
      affected: ["https://minside.nordlys.example"],
      description: doc(p("The session cookie is Secure and HttpOnly but has no SameSite attribute, so older browsers send it on cross-site requests.")),
      impact: doc(p("Makes any future cross-site request forgery weakness easier to exploit. We found no such weakness.")),
      recommendation: doc(p("Set SameSite=Lax on the session cookie.")),
      state: "ready",
      by: "jonas",
      created: -37,
      remediation: { status: "resolved", fixers: ["henrik"], ticket: "PORTAL-417", changed: -14, resolved: -14 },
      retests: [
        {
          requestedBy: "henrik",
          requestedAt: -18,
          requestNote: "SameSite=Lax set on all cookies.",
          result: "passed",
          resultNote: "Set-Cookie now includes SameSite=Lax. Verified in Chrome and Firefox.",
          tester: "jonas",
          performedAt: -14,
        },
      ],
    },
    {
      title: "Server version in error pages",
      severity: "info",
      cwe: "209",
      owasp: "A05:2021",
      system: "PORTAL",
      affected: ["https://minside.nordlys.example/404"],
      description: doc(p("Error pages name the application server and its exact version.")),
      recommendation: doc(p("Use a generic error page.")),
      state: "ready",
      by: "jonas",
      created: -36,
      remediation: {
        status: "risk_accepted",
        changed: -24,
        riskReason: "The application server is replaced in the platform upgrade in Q2 2027, and the version shown has no known vulnerabilities. Not worth a change before then.",
        riskUntil: 195,
        riskBy: "maria",
      },
    },
    {
      title: "Search for contracts gives database errors to the browser",
      severity: "low",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:N/A:N",
      cwe: "209",
      owasp: "A05:2021",
      system: "PORTAL",
      affected: ["GET /api/contracts/search?q={text}"],
      description: doc(p("A single quote or an unfinished wildcard in the search text makes the server answer 500 with the database's own message, including the name of the table and the driver. The query is parameterised, so this is no injection: 1 900 variants were tried.")),
      impact: doc(p("The messages tell an attacker which database and tables are behind the portal. That makes the next attempt easier, but gives no access by itself.")),
      steps: doc(p("Sign in as a private customer and search for a single quote:"), code("http", "GET /api/contracts/search?q=%27 HTTP/1.1\nHost: minside.nordlys.example")),
      recommendation: doc(p("Answer with a general error and a reference number, and write the details to the log.")),
      state: "ready",
      source: "agent",
      sourceDetail: "API fuzzing agent",
      by: "fuzzer",
      assignee: "jonas",
      created: -38,
      evidence: [
        http(
          "GET /api/contracts/search?q=%27 HTTP/1.1\nHost: minside.nordlys.example\nAuthorization: Bearer <customer A>",
          'HTTP/1.1 500 Internal Server Error\nContent-Type: application/json\n\n{"error":"org.postgresql.util.PSQLException: unterminated quoted string at or near \\"\'\\"","table":"contract_search"}',
          "The database's message in the answer",
        ),
      ],
      remediation: { status: "in_progress", fixers: ["mikkel"], ticket: "PORTAL-419", changed: -11 },
      threads: [{ visibility: "internal", resolved: true, comments: [["jonas", "Tried it by hand with customer A: same answer, and no injection. Accepted.", -37]] }],
    },
  ],
  checklists: [
    {
      template: "Web application (OWASP WSTG)",
      results: [
        ["WSTG-INFO-02", "pass"], ["WSTG-INFO-05", "pass"], ["WSTG-CONF-02", "pass"], ["WSTG-CONF-05", "pass"], ["WSTG-CONF-07", "pass"],
        ["WSTG-CONF-12", "fail", "CSP allows inline script.", 2], ["WSTG-IDNT-04", "pass"], ["WSTG-ATHN-02", "na", "No default accounts."],
        ["WSTG-ATHN-03", "fail", "", 4], ["WSTG-ATHN-04", "pass"], ["WSTG-ATHN-09", "fail", "", 3], ["WSTG-ATHZ-01", "pass"],
        ["WSTG-ATHZ-02", "pass"], ["WSTG-ATHZ-03", "pass"], ["WSTG-ATHZ-04", "fail", "Invoices. Contracts and meters are fine.", 1],
        ["WSTG-SESS-02", "fail", "", 5], ["WSTG-SESS-03", "pass"], ["WSTG-SESS-05", "pass"], ["WSTG-SESS-06", "pass"], ["WSTG-SESS-07", "pass"],
        ["WSTG-INPV-01", "pass"], ["WSTG-INPV-02", "fail", "", 2], ["WSTG-INPV-05", "pass"], ["WSTG-INPV-12", "na"], ["WSTG-INPV-18", "pass"],
        ["WSTG-INPV-19", "pass"], ["WSTG-ERRH-01", "fail", "Version in error pages.", 6], ["WSTG-CRYP-01", "pass"], ["WSTG-BUSL-01", "pass"],
        ["WSTG-BUSL-05", "pass"], ["WSTG-BUSL-08", "pass"], ["WSTG-CLNT-09", "pass"],
      ],
    },
  ],
  notes: [
    ["jonas", "note", "Mapped the API from the OpenAPI document: 64 endpoints, 19 take an object id. Starting authorization tests with customers A and B.", -44],
    ["jonas", "note", "Invoice ids are sequential and not bound to the customer. Stopped after confirming with two neighbouring invoices; informed Maria by phone as agreed for high findings.", -41],
    ["jonas", "note", "Contracts and metering points correctly scoped to the customer. Only invoices affected.", -40],
  ],
};

// ---------------------------------------------------------------------------
// PT-26-014 Payments API — consultancy, findings in QA

const payments: EngagementSpec = {
  code: "PT-26-014",
  title: "Payments API",
  subtitle: "API penetration test",
  type: "api",
  status: "reporting",
  summary: "Fjord Security tests the payments API used by the portal, the app and partner merchants. PCI DSS annual test.",
  start: -24,
  end: -13,
  vendor: true,
  label: "strictly-confidential",
  members: [["lars", "lead"], ["sofie", "tester"], ["ingrid", "reviewer"]],
  systems: ["PAY"],
  scope: [
    { kind: "api", value: "https://pay-api.nordlys.example/v2", notes: "Merchant and internal APIs. Two merchant accounts in the test environment, one in production.", system: "PAY" },
    { kind: "url", value: "https://pay-api.nordlys.example/webhooks", notes: "Callbacks from the card acquirer.", system: "PAY" },
    { kind: "host", value: "pay-api.nordlys.example", notes: "TLS and HTTP configuration.", system: "PAY" },
    { kind: "other", value: "Card acquirer's systems", notes: "Third party.", inScope: false },
  ],
  fields: { approach: "Grey box", change_ticket: "CHG-21207", cost_centre: "4420" },
  created: -40,
  sections: [
    {
      title: "Executive summary",
      role: "executive-summary",
      content: doc(
        p("Fjord Security tested the payments API for two weeks. The most serious problem is a missing tenant check in the refund endpoint: ", b("a merchant can refund payments that belong to other merchants"), ", up to the full amount, to any card."),
        p(i("Draft: the summary is finished when the remaining findings have passed QA.")),
        cmp("severity-summary", {}),
      ),
    },
    {
      title: "Scope and approach",
      role: "scope",
      content: doc(
        p("The test covered the merchant API, the internal API used by the portal and the app, and the webhook endpoint that receives callbacks from the card acquirer. The testers had two merchant accounts in the test environment and read-only access to one production merchant."),
        cmp("scope-table", {}),
      ),
    },
    { title: "Summary of findings", role: "", content: doc(cmp("findings-table", {})) },
    { title: "Attack paths", role: "", content: doc(cmp("attack-paths", {})) },
    { title: "Findings", role: "findings", content: doc(cmp("finding-details", {})) },
    { title: "Severity ratings", role: "appendix", content: doc(cmp("severity-scale", {})) },
  ],
  paths: [
    {
      title: "From an unpaid order to money in the bank",
      severity: "critical",
      outcome: "Real money is paid out for orders that nobody paid for",
      by: "lars",
      at: -14,
      steps: [
        { title: "Place an order and stop before paying", text: "An ordinary customer account is enough. The payment id is in the address of the page after checkout." },
        { title: "Tell the platform that the order is paid", text: "One request with an invented signature. The payment is marked as captured, although no card was charged.", finding: 2 },
        { title: "Ask for the money back", text: "The API key of any merchant will do. The refund goes to a card the attacker chooses.", finding: 1 },
      ],
    },
  ],
  findings: [
    {
      title: "Any merchant can refund another merchant's payments",
      severity: "critical",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:N",
      cwe: "639",
      owasp: "API1:2023",
      system: "PAY",
      affected: ["POST /v2/payments/{paymentId}/refunds"],
      description: doc(
        p("The refund endpoint checks that the API key is valid, but not that the payment belongs to the merchant the key was issued to. Payment ids are UUIDs, but they are included in the receipt link every customer gets by email, and in the redirect after checkout."),
      ),
      impact: doc(
        p("A merchant, or anyone who has stolen a merchant's API key, can refund other merchants' payments to a card of their choosing. Refunds are settled by the acquirer within two days and are hard to reverse."),
        p("With a payment id from one receipt, we refunded 1 kr of a test payment made with the other merchant account."),
      ),
      steps: doc(
        ol(
          "Make a payment of 10 kr as merchant B (test environment) and note the payment id from the receipt link.",
          "Call the refund endpoint with merchant A's API key:",
        ),
        code("http", 'POST /v2/payments/4f1c2b7e-9d0a-4c55-8f0e-2b8a1c3d9e11/refunds HTTP/1.1\nHost: pay-api-test.nordlys.example\nAuthorization: Bearer mk_test_A…\nContent-Type: application/json\n\n{"amount": 100, "currency": "NOK"}'),
        p("The refund is accepted and appears in merchant B's settlement report."),
      ),
      recommendation: doc(
        ul(
          "Load the payment through the merchant the API key belongs to and reject the request when it isn't theirs.",
          "Apply the same check to captures and cancellations, which share the lookup code.",
          "Review refunds from the last 13 months for refunds issued by a different merchant than the one that took the payment.",
        ),
      ),
      references: ["https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/"],
      state: "ready",
      by: "lars",
      created: -19,
      exploited: true,
      evidence: [
        http(
          'POST /v2/payments/4f1c2b7e-9d0a-4c55-8f0e-2b8a1c3d9e11/refunds HTTP/1.1\nHost: pay-api-test.nordlys.example\nAuthorization: Bearer mk_test_A_7Qh…\nContent-Type: application/json\n\n{"amount":100,"currency":"NOK"}',
          'HTTP/1.1 201 Created\nContent-Type: application/json\n\n{\n  "refundId": "rf_01JF4K2C8M",\n  "paymentId": "4f1c2b7e-9d0a-4c55-8f0e-2b8a1c3d9e11",\n  "merchantId": "m_B_test",\n  "amount": 100,\n  "status": "accepted"\n}',
          "Merchant A refunds merchant B's payment",
        ),
      ],
      threads: [
        {
          visibility: "internal",
          resolved: true,
          comments: [
            ["ingrid", "Clear and well evidenced. Approved. I've told Erik by phone so they can start on the fix before the report is out.", -12],
          ],
        },
      ],
    },
    {
      title: "Webhook callbacks accepted without signature verification",
      severity: "high",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N",
      cwe: "347",
      owasp: "API10:2023",
      system: "PAY",
      affected: ["POST /webhooks/acquirer"],
      description: doc(
        p("The acquirer signs every callback with an HMAC in the X-Signature header. The webhook endpoint reads the header but never compares it, so any request with the right shape is accepted."),
      ),
      impact: doc(p("Anyone on the internet can mark pending payments as paid, which releases orders and top-ups without money changing hands.")),
      steps: doc(p("Send a callback with an arbitrary signature for a pending payment. Its status changes to captured.")),
      recommendation: doc(
        ul(
          "Verify the HMAC over the raw body with a constant-time comparison before parsing the payload.",
          "Reject callbacks older than five minutes and remember processed event ids to stop replays.",
        ),
      ),
      state: "in_review",
      by: "sofie",
      created: -16,
      exploited: true,
      evidence: [
        http(
          'POST /webhooks/acquirer HTTP/1.1\nHost: pay-api-test.nordlys.example\nX-Signature: t=1733990000,v1=0000000000000000000000000000000000000000000000000000000000000000\nContent-Type: application/json\n\n{"type":"payment.captured","paymentId":"7a0e…","amount":49900}',
          "HTTP/1.1 204 No Content",
          "A callback with a zeroed signature is accepted",
        ),
      ],
    },
    {
      title: "Card holder name and last four digits written to application logs",
      severity: "medium",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:N/A:N",
      cwe: "532",
      owasp: "A09:2021",
      system: "PAY",
      affected: ["payments-api container logs", "Log index pay-prod-*"],
      template: "Sensitive data in logs",
      description: doc(p("Failed authorisations are logged with the full acquirer response, which includes the card holder's name and the last four digits of the card.")),
      impact: doc(p("Everyone with read access to the payment logs can see card holder data. The logs are shipped to the central log platform.")),
      recommendation: doc(p("Log the acquirer's response code only, mask card holder data in the logging framework, and delete what has been collected.")),
      state: "changes_requested",
      by: "sofie",
      created: -15,
      threads: [
        {
          visibility: "internal",
          field: "impact",
          quote: "The logs are shipped to the central log platform.",
          comments: [
            ["ingrid", "Which index and how long is it kept? Erik will ask how many records are affected and whether the data left the PCI zone. Please add both before I approve.", -9],
            ["sofie", "Asking Tor for the retention and the shipping rules. I'll update it tomorrow.", -9],
          ],
        },
      ],
    },
    {
      title: "Stack traces returned for malformed JSON",
      severity: "low",
      cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N",
      cwe: "209",
      owasp: "API8:2023",
      system: "PAY",
      affected: ["All /v2 endpoints"],
      template: "Verbose error messages",
      description: doc(p("A request body that isn't valid JSON returns a 500 response with the full Java stack trace, including framework versions and internal package names.")),
      recommendation: doc(p("Return a 400 with a generic message and log the details on the server.")),
      state: "draft",
      by: "sofie",
      created: -14,
    },
    {
      title: "TLS 1.0 and 1.1 accepted",
      severity: "low",
      cwe: "326",
      owasp: "A02:2021",
      system: "PAY",
      affected: ["pay-api.nordlys.example:443"],
      description: doc(p("The host accepts TLS 1.0 and TLS 1.1 connections.")),
      state: "triage",
      source: "import",
      sourceDetail: "nuclei: deprecated-tls",
      by: "lars",
      created: -22,
      evidence: [{ kind: "text", caption: "Nuclei output", body: "[deprecated-tls:tls_1.0] [ssl] [info] pay-api.nordlys.example:443 [tls10]\n[deprecated-tls:tls_1.1] [ssl] [info] pay-api.nordlys.example:443 [tls11]" }],
    },
    {
      title: "Strict-Transport-Security header missing",
      severity: "info",
      cwe: "693",
      owasp: "A05:2021",
      system: "PAY",
      affected: ["https://pay-api.nordlys.example"],
      description: doc(p("Responses don't include the Strict-Transport-Security header.")),
      state: "triage",
      source: "import",
      sourceDetail: "nuclei: http-missing-security-headers:strict-transport-security",
      by: "lars",
      created: -22,
    },
    {
      title: "Server header discloses nginx",
      severity: "info",
      system: "PAY",
      affected: ["https://pay-api.nordlys.example"],
      description: doc(p("The Server response header names nginx.")),
      state: "dismissed",
      source: "import",
      sourceDetail: "nuclei: tech-detect:nginx",
      by: "lars",
      created: -22,
      threads: [{ visibility: "internal", resolved: true, comments: [["lars", "Dismissed: the header shows no version, and the API sits behind the WAF anyway.", -21]] }],
    },
  ],
  checklists: [
    {
      template: "API (OWASP API Security Top 10)",
      results: [
        ["API1", "fail", "Refunds, captures and cancellations.", 1], ["API2", "pass"], ["API3", "pass"], ["API4", "pass"], ["API5", "pass"],
        ["API6", "in_progress", "Top-up bonus abuse still to test."], ["API7", "pass"], ["API8", "fail", "Stack traces.", 4], ["API9", "pass"], ["API10", "fail", "Webhook signatures.", 2],
      ],
    },
  ],
  imports: [{ tool: "nuclei", fileName: "pay-api-nuclei.jsonl", by: "lars", at: -22, stats: { total: 23, created: 3, updated: 0, unchanged: 0, skipped: 20 } }],
  notes: [
    ["sofie", "note", "Webhook endpoint parses the body before looking at X-Signature, and never compares it. Confirmed in test with a zeroed signature.", -16],
    ["lars", "note", "Refund endpoint: merchant check missing. Captures and cancellations share the lookup, all three affected. Erik informed.", -19],
  ],
  log: [
    { who: "lars", day: -22, time: "08:12", minutes: 95, tool: "Nuclei", command: "nuclei -u https://pay-api.nordlys.example -rl 20 -jsonl -o pay-api.jsonl", source: "198.51.100.61", target: "https://pay-api.nordlys.example", description: "Known issues and configuration, 20 requests a second as agreed with Tor.", outcome: "23 results, 3 to look at", tags: ["recon"] },
    { who: "lars", day: -19, time: "09:40", minutes: 25, tool: "Burp Repeater", command: "POST /v2/payments/pay_7Q2M/refunds HTTP/1.1", source: "198.51.100.61", target: "https://pay-api.nordlys.example/v2/payments", account: "merchant-b (test)", description: "Refund of a payment that belongs to merchant A.", output: "HTTP/1.1 201 Created\n{\"refund\":\"re_55K1\",\"amount\":100,\"currency\":\"NOK\"}", outcome: "Refunded 1 krone across merchants", finding: 1 },
    { who: "sofie", day: -16, time: "11:05", minutes: 10, tool: "curl", command: "curl -X POST https://pay-api.nordlys.example/webhooks/payment -H 'X-Signature: 0000' -d @callback.json", source: "198.51.100.62", target: "https://pay-api.nordlys.example/webhooks", description: "A callback with a signature of zeros, for an order of our own.", outcome: "Accepted, the order became paid", finding: 2 },
    { who: "sofie", day: -15, time: "12:30", minutes: 8, tool: "testssl.sh", command: "testssl.sh --protocols --headers pay-api.nordlys.example", source: "198.51.100.62", target: "pay-api.nordlys.example:443", outcome: "TLS 1.0 and 1.1 are on", tags: ["tls"], finding: 5 },
  ],
};

// ---------------------------------------------------------------------------
// PT-26-016 Smart meter backend and app — testing now, agents in the team

const meter: EngagementSpec = {
  code: "PT-26-016",
  title: "Smart meter backend and mobile app",
  subtitle: "API and mobile application penetration test",
  type: "api",
  status: "active",
  summary: "The meter readings API and the Android and iOS apps that use it. Two agents map the attack surface and fuzz the API while the testers work.",
  start: -10,
  end: 1,
  label: "confidential",
  members: [["aisha", "lead"], ["jonas", "tester"], ["ingrid", "reviewer"], ["recon", "agent"], ["fuzzer", "agent"]],
  systems: ["METER", "APP"],
  scope: [
    { kind: "api", value: "https://meter-api.nordlys.example/v2", notes: "Readings, alerts and meter management. Two test households.", system: "METER" },
    { kind: "domain", value: "*.meter-api.nordlys.example", notes: "Including staging hosts.", system: "METER" },
    { kind: "mobile_app", value: "no.nordlys.app (Android 5.8.0)", notes: "Release build from the Play Store.", system: "APP" },
    { kind: "mobile_app", value: "no.nordlys.app (iOS 5.8.0)", notes: "TestFlight build.", system: "APP" },
    { kind: "ip_range", value: "10.40.0.0/16", notes: "Head-end network for the meters.", inScope: false },
  ],
  fields: { approach: "Grey box", cost_centre: "5120" },
  created: -21,
  findings: [
    {
      title: "Meter readings of any household available through the app API",
      severity: "high",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
      cwe: "639",
      owasp: "API1:2023",
      system: "METER",
      affected: ["GET /v2/readings?meterId={id}"],
      description: doc(
        p("The readings endpoint takes a meter id and returns hourly readings without checking that the meter belongs to the signed-in customer. Meter ids are the 18-digit metering point ids printed on every invoice."),
      ),
      steps: doc(p("Sign in as household A and request readings for household B's metering point id.")),
      state: "draft",
      by: "aisha",
      assignee: "aisha",
      created: -4,
      edited: -0.2,
      exploited: true,
      evidence: [
        http(
          "GET /v2/readings?meterId=707057500012345679&from=2026-12-01 HTTP/1.1\nHost: meter-api.nordlys.example\nAuthorization: Bearer <household A>",
          'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"meterId":"707057500012345679","unit":"kWh","readings":[{"hour":"2026-12-01T00:00:00+01:00","value":1.42},{"hour":"2026-12-01T01:00:00+01:00","value":1.38}, …]}',
          "Household A reads household B's consumption",
        ),
      ],
    },
    {
      title: "Refresh token stored unencrypted on Android",
      severity: "medium",
      cvss: "CVSS:3.1/AV:L/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
      cwe: "922",
      owasp: "",
      system: "APP",
      affected: ["no.nordlys.app 5.8.0 (Android)", "shared_prefs/auth.xml"],
      template: "Insecure storage of tokens on the device",
      description: doc(
        p("The Android app keeps the refresh token in plain shared preferences. The token is valid for 180 days and is not bound to the device. The iOS app uses the Keychain and is not affected."),
      ),
      impact: doc(p("A device backup or malware with storage access gives an attacker the customer's account for up to six months, including the ability to change the invoice address.")),
      steps: doc(p("Install the app on a rooted test device, sign in, and read the file:"), code("shell", "adb shell su -c cat /data/data/no.nordlys.app/shared_prefs/auth.xml")),
      recommendation: doc(
        ul(
          "Store the token with EncryptedSharedPreferences backed by the Android Keystore.",
          "Exclude auth.xml from backups (android:fullBackupContent).",
          "Shorten the refresh token lifetime and rotate it on every use.",
        ),
      ),
      state: "in_review",
      by: "jonas",
      created: -6,
      evidence: [
        {
          kind: "text",
          caption: "Contents of shared_prefs/auth.xml",
          body: '<?xml version=\'1.0\' encoding=\'utf-8\' standalone=\'yes\' ?>\n<map>\n    <string name="refresh_token">rt_2f8c…[redacted]</string>\n    <long name="expires_at" value="1781395200000" />\n</map>',
        },
      ],
    },
    {
      title: "Version 1 of the API still answers and skips the token check",
      severity: "medium",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
      cwe: "306",
      owasp: "API9:2023",
      system: "METER",
      affected: ["GET /v1/meters/{id}/status", "GET /v1/alerts"],
      description: doc(p("The old API was replaced in 2024, but the gateway still sends /v1 to it. Two of its nine endpoints answer without a token. They tell whether a meter is online and list the alerts of the last 24 hours.")),
      impact: doc(p("Anybody can follow whether a household's meter is online, and see where the power is out before customers are told.")),
      steps: doc(p("Ask without an Authorization header:"), code("http", "GET /v1/meters/707057500012345678/status HTTP/1.1\nHost: meter-api.nordlys.example")),
      recommendation: doc(p("Take /v1 out of the gateway. No app newer than 4.0 uses it.")),
      state: "ready",
      source: "agent",
      sourceDetail: "Recon agent",
      by: "recon",
      assignee: "jonas",
      created: -9,
      evidence: [
        http(
          "GET /v1/meters/707057500012345678/status HTTP/1.1\nHost: meter-api.nordlys.example",
          'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"meterId":"707057500012345678","online":true,"lastSeen":"2026-12-14T05:58:12Z","firmware":"3.4.1"}',
          "An answer without a token",
        ),
      ],
      threads: [{ visibility: "internal", resolved: true, comments: [["jonas", "Confirmed from my own machine, without a token. The other seven endpoints answer 401.", -8], ["ingrid", "Good find. Approved.", -7]] }],
    },
    {
      title: "Swagger UI exposed on the staging host",
      severity: "info",
      cwe: "200",
      owasp: "API9:2023",
      system: "METER",
      affected: ["https://staging.meter-api.nordlys.example/swagger-ui/"],
      description: doc(
        p("The staging host serves interactive API documentation without authentication. It lists 14 internal endpoints under /internal/ that are not in the public specification, including /internal/meters/{id}/disconnect."),
      ),
      recommendation: doc(p("Remove the documentation from internet-facing hosts or put it behind single sign-on.")),
      state: "triage",
      source: "agent",
      sourceDetail: "Recon agent",
      by: "recon",
      created: -8,
      evidence: [
        http(
          "GET /swagger-ui/index.html HTTP/1.1\nHost: staging.meter-api.nordlys.example",
          "HTTP/1.1 200 OK\nContent-Type: text/html\n\n<!DOCTYPE html><html><head><title>Swagger UI</title>…",
          "Swagger UI served without authentication",
        ),
      ],
    },
    {
      title: "Server error on oversized page size in /v2/readings",
      severity: "low",
      cwe: "770",
      owasp: "API4:2023",
      system: "METER",
      affected: ["GET /v2/readings?pageSize={n}"],
      description: doc(p("pageSize values above 100 000 return HTTP 500 after about 28 seconds. Smaller values are capped at 1 000 as documented, so the cap is applied after the query runs.")),
      recommendation: doc(p("Validate pageSize before querying and reject values above the documented maximum.")),
      state: "triage",
      source: "agent",
      sourceDetail: "API fuzzing agent",
      by: "fuzzer",
      created: -5,
      evidence: [
        http(
          "GET /v2/readings?meterId=707057500012345678&pageSize=1000000 HTTP/1.1\nHost: meter-api.nordlys.example\nAuthorization: Bearer <household A>",
          'HTTP/1.1 500 Internal Server Error\nContent-Type: application/json\n\n{"error":"internal","correlationId":"c3b1a9e0"}',
          "28.4 s to a 500 response",
        ),
      ],
    },
    {
      title: "Authorization difference on GET /v2/readings when meterId is an array",
      severity: "high",
      cwe: "639",
      owasp: "API1:2023",
      system: "METER",
      affected: ["GET /v2/readings?meterId[]={id}"],
      description: doc(p("With household A's token, meterId[]=<household B's meter> returned 200 with readings, while the same request with household B's token for household A's meter also returned 200. Expected 403 for both.")),
      state: "triage",
      source: "agent",
      sourceDetail: "API fuzzing agent",
      by: "fuzzer",
      created: -3,
      duplicateOf: 1,
    },
    {
      title: "GraphQL introspection enabled on the app gateway",
      severity: "info",
      cwe: "200",
      owasp: "API8:2023",
      system: "APP",
      affected: ["https://app-gw.nordlys.example/graphql"],
      description: doc(p("The app gateway answers introspection queries and returns the full schema, including mutations the app doesn't use.")),
      state: "triage",
      source: "agent",
      sourceDetail: "Recon agent",
      by: "recon",
      created: -2,
    },
  ],
  checklists: [
    {
      template: "API (OWASP API Security Top 10)",
      results: [
        ["API1", "fail", "Readings by meter id.", 1], ["API2", "pass"], ["API3", "in_progress"], ["API4", "in_progress", "Fuzzing agent found a page size issue; checking uploads next."],
        ["API5", "untested"], ["API8", "in_progress"], ["API9", "fail", "Staging documentation exposed."],
      ],
    },
    {
      template: "Mobile app (OWASP MASVS)",
      results: [["MASVS-STORAGE-1", "fail", "Android only.", 2], ["MASVS-STORAGE-2", "pass"], ["MASVS-NETWORK-1", "pass"], ["MASVS-NETWORK-2", "na", "Pinning not required by the threat model."], ["MASVS-AUTH-1", "in_progress"]],
    },
  ],
  notes: [
    ["recon", "agent_log", "Enumerated 41 hosts under meter-api.nordlys.example from certificate transparency and DNS. 3 respond on 443: api, staging, metrics (401). Swagger UI on staging is open; proposed a finding.", -8],
    ["aisha", "note", "Kick-off done. Test households A and B set up by Nina's team. Agents added to the engagement; recon runs nightly, the fuzzer runs on the readings and alerts endpoints only.", -10],
    ["fuzzer", "agent_log", "Fuzzed 37 operations from openapi-v2.json with households A and B (6 400 requests). 2 authorization differences, 1 server error. Proposed 2 findings for triage.", -3],
    ["recon", "lead", "The staging API answers OPTIONS on /internal/billing with 200. Look at what is behind it, with the test account of household A.", -8],
    ["fuzzer", "lead", "Meter ids are counted up. Check whether the reading history takes the id of somebody else's meter.", -3],
    ["fuzzer", "lead", "A 500 from /v1/tariffs when the date is empty: does it say more than it should?", -4, "Only a generic error page. Nothing in it."],
    ["jonas", "note", "Android: refresh token in plain shared prefs, 180 days. iOS uses the Keychain. Written up as F-02.", -6],
    ["aisha", "note", "Readings endpoint: no ownership check on meterId. Confirmed manually; the fuzzer's array variant is the same bug.", -4],
  ],
  log: [
    { who: "recon", day: -9, time: "01:10", minutes: 12, tool: "httpx", command: "httpx -u https://meter-api.nordlys.example -path /v1/alerts,/v2/alerts,/v3/alerts -status-code", source: "203.0.113.40", target: "https://meter-api.nordlys.example", description: "Older and newer versions of the API.", outcome: "/v1 answers without a token", tags: ["recon"], finding: 3 },
    { who: "recon", day: -8, time: "01:00", minutes: 42, tool: "subfinder and httpx", command: "subfinder -d meter-api.nordlys.example -silent | httpx -title -status-code -json", source: "203.0.113.40", target: "*.meter-api.nordlys.example", description: "Hosts from certificate transparency and DNS, then one request to each.", output: "https://api.meter-api.nordlys.example [200]\nhttps://staging.meter-api.nordlys.example [200] [Swagger UI]\nhttps://metrics.meter-api.nordlys.example [401]", outcome: "41 names, 3 hosts answer", tags: ["recon"] },
    { who: "recon", day: -8, time: "01:45", minutes: 65, tool: "nmap", command: "nmap -sV -Pn --top-ports 1000 -iL hosts.txt -oA meter", source: "203.0.113.40", target: "*.meter-api.nordlys.example", outcome: "443 only", tags: ["recon"] },
    { who: "jonas", day: -8, time: "09:05", minutes: 5, tool: "curl", command: "curl -i https://meter-api.nordlys.example/v1/meters/707057500012345678/status", source: "203.0.113.25", target: "https://meter-api.nordlys.example/v1", description: "What the agent said about version 1, without a token.", outcome: "Answers without a token", finding: 3 },
    { who: "aisha", day: -7, time: "09:20", minutes: 50, tool: "ffuf", command: "ffuf -u https://meter-api.nordlys.example/v2/FUZZ -w api-words.txt -rate 10", source: "203.0.113.24", target: "https://meter-api.nordlys.example/v2", account: "household-a (test)", description: "Operations that aren't in the OpenAPI document.", outcome: "Nothing new", tags: ["web"] },
    { who: "jonas", day: -6, time: "10:15", minutes: 130, tool: "adb and jadx", command: "adb shell run-as no.nordlys.app cat shared_prefs/session.xml", target: "no.nordlys.app (Android 5.8.0)", description: "What the app keeps on the phone. Our own phone, nothing was sent to a server.", outcome: "Refresh token in plain text", tags: ["mobile"], finding: 2 },
    { who: "aisha", day: -4, time: "08:40", minutes: 15, tool: "Burp Repeater", command: "GET /v2/readings?meterId=NO-7055-2214 HTTP/1.1", source: "203.0.113.24", target: "https://meter-api.nordlys.example/v2/readings", account: "household-a (test)", description: "Household B's meter with household A's sign-in.", output: "HTTP/1.1 200 OK\n{\"meterId\":\"NO-7055-2214\",\"readings\":[{\"hour\":\"2026-11-02T00\",\"kwh\":1.42}]}", outcome: "Got household B's readings", finding: 1 },
    { who: "fuzzer", day: -3, time: "20:00", minutes: 185, tool: "RESTler", command: "restler fuzz-lean --grammar_file grammar.py --time_budget 3 --host meter-api.nordlys.example", source: "203.0.113.41", target: "https://meter-api.nordlys.example/v2", account: "household-a, household-b (test)", description: "37 operations from openapi-v2.json, 6 400 requests, 1 request a second.", outcome: "2 authorization differences, 1 server error", tags: ["fuzzing"] },
    { who: "jonas", day: -1, time: "12:10", minutes: 20, tool: "Phone call", target: "Nina Pedersen", description: "Told her that the page size test can slow down the readings for a minute, and when.", outcome: "Fine between 13 and 14" },
    { who: "jonas", day: -1, time: "13:05", minutes: 6, tool: "Burp Intruder", command: "GET /v2/readings?pageSize=§100000§ HTTP/1.1", source: "203.0.113.25", target: "https://meter-api.nordlys.example/v2/readings", account: "household-b (test)", description: "How large a page the API gives.", output: "HTTP/1.1 500 Internal Server Error\n{\"error\":\"OutOfMemoryError\"}", outcome: "Server error from 50 000. Stopped after four requests." },
    { who: "recon", day: -0.03, tool: "nuclei", command: "nuclei -l hosts.txt -rl 10 -jsonl", source: "203.0.113.40", target: "*.meter-api.nordlys.example", description: "The nightly run, started again after the new release.", tags: ["recon"] },
  ],
};

// ---------------------------------------------------------------------------
// PT-26-008 SCADA historian — delivered, overdue findings

const scada: EngagementSpec = {
  code: "PT-26-008",
  title: "SCADA historian",
  subtitle: "Industrial control system assessment",
  type: "ot",
  status: "delivered",
  summary: "Assessment of the process historian and its DMZ replica, from the corporate network and from the OT jump host. NIS2 preparation.",
  start: -122,
  end: -111,
  label: "strictly-confidential",
  theme: "Flawtrail",
  members: [["ingrid", "lead"], ["jonas", "tester"]],
  systems: ["SCADA"],
  scope: [
    { kind: "host", value: "hist01.ot.nordlys.example", notes: "Historian server and web console.", system: "SCADA" },
    { kind: "host", value: "hist-replica.dmz.nordlys.example", notes: "Read-only replica for planning.", system: "SCADA" },
    { kind: "ip_range", value: "10.80.12.0/24", notes: "OT DMZ. Passive and low-rate scanning only.", system: "SCADA" },
    { kind: "other", value: "Controllers and RTUs", notes: "Safety: no active testing of field devices.", inScope: false },
  ],
  fields: { approach: "White box", change_ticket: "CHG-19774", cost_centre: "6100" },
  created: -140,
  delivered: -104,
  sections: [
    {
      title: "Executive summary",
      role: "executive-summary",
      content: doc(
        p("The historian is well separated from the internet, but once an attacker is on the corporate network, ", b("the historian's web console opens with the vendor's default password"), ". From there the testers could change retention settings and read all process data. We found no route from the historian to the controllers themselves."),
        cmp("severity-summary", {}),
      ),
    },
    { title: "Scope and approach", role: "scope", content: doc(p("Testing was done from the corporate network and from the OT jump host, with the plant operators informed. Only passive and low-rate scanning was allowed in the OT DMZ."), cmp("scope-table", {})) },
    { title: "Summary of findings", role: "", content: doc(cmp("findings-table", {})) },
    { title: "Findings", role: "findings", content: doc(cmp("finding-details", {})) },
    { title: "Severity ratings", role: "appendix", content: doc(cmp("severity-scale", {})) },
  ],
  findings: [
    {
      title: "Historian web console accepts the vendor's default password",
      severity: "high",
      cvss: "CVSS:3.1/AV:A/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
      cwe: "1392",
      owasp: "A07:2021",
      system: "SCADA",
      affected: ["https://hist01.ot.nordlys.example:8443/admin"],
      template: "Default credentials",
      description: doc(p("The administrative web console of the historian accepts the default administrator account documented in the vendor's installation guide. The console is reachable from the corporate network through the OT firewall.")),
      impact: doc(p("Anyone on the corporate network can take full control of the historian: read all process data, change retention so data is lost, and add accounts. Process data is used for grid planning and incident analysis.")),
      recommendation: doc(
        ul("Change the administrator password and store it in the OT password vault.", "Allow the console only from the OT jump host.", "Add a credential review to the OT commissioning checklist."),
      ),
      state: "ready",
      by: "jonas",
      created: -118,
      exploited: true,
      remediation: { status: "open", fixers: ["nina"], ticket: "OT-CHG-2219", changed: -104 },
      threads: [
        {
          visibility: "shared",
          comments: [
            ["nina", "Changing the password needs a vendor change window because the replica service uses the same account. The next window is in a few weeks. Until then we've restricted the console to the OT jump host in the firewall.", -60],
            ["ingrid", "Thanks. The firewall change removes the exposure from the corporate network, which was the main risk. Could you record that as a compensating control here, and request a retest after the change window?", -59],
            ["nina", "Will do.", -59],
          ],
        },
      ],
    },
    {
      title: "Windows hosts missing 14 months of security updates",
      severity: "medium",
      cvss: "CVSS:3.1/AV:A/AC:H/PR:L/UI:N/S:U/C:H/I:H/A:N",
      cwe: "1395",
      owasp: "A06:2021",
      system: "SCADA",
      affected: ["hist01.ot.nordlys.example", "hist-replica.dmz.nordlys.example"],
      description: doc(p("Both historian servers last received Windows updates 14 months before the test. Several missing updates fix remotely exploitable vulnerabilities.")),
      impact: doc(p("Known, public exploits could give an attacker on the same network segment control of the servers.")),
      recommendation: doc(p("Patch both servers in the next maintenance window and put them on the quarterly OT patch cycle the vendor supports.")),
      state: "ready",
      by: "jonas",
      created: -116,
      remediation: { status: "in_progress", fixers: ["silje"], ticket: "OT-CHG-2231", changed: -40 },
    },
    {
      title: "Unencrypted OPC traffic between the historian and its replica",
      severity: "medium",
      cvss: "CVSS:3.1/AV:A/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N",
      cwe: "319",
      owasp: "A02:2021",
      system: "SCADA",
      affected: ["hist01 → hist-replica, TCP 4840"],
      description: doc(p("Process data is replicated over OPC UA with security mode None.")),
      impact: doc(p("Anyone on the OT DMZ segment can read process data in transit and, in theory, inject values into the replica.")),
      recommendation: doc(p("Switch replication to OPC UA SignAndEncrypt with certificates from the OT PKI.")),
      state: "ready",
      by: "jonas",
      created: -115,
      remediation: {
        status: "risk_accepted",
        changed: -70,
        riskReason: "The segment is reachable only by the historian and its replica. Encryption needs the vendor upgrade planned for next year; the firewall rules are reviewed monthly until then.",
        riskUntil: 104,
        riskBy: "nina",
      },
    },
    {
      title: "SMBv1 enabled on the historian server",
      severity: "low",
      cwe: "327",
      system: "SCADA",
      affected: ["hist01.ot.nordlys.example"],
      description: doc(p("The historian server still accepts SMB version 1.")),
      recommendation: doc(p("Disable SMBv1.")),
      state: "ready",
      by: "jonas",
      created: -114,
      remediation: { status: "resolved", fixers: ["silje"], changed: -32, resolved: -32 },
      retests: [{ requestedBy: "nina", requestedAt: -40, requestNote: "Disabled by group policy.", result: "passed", resultNote: "SMBv1 negotiation refused.", tester: "jonas", performedAt: -32 }],
    },
  ],
  notes: [["jonas", "note", "Web console on 8443 accepts the default admin account from the installation guide. Logged in, looked, logged out. No changes made. Ingrid and Nina informed the same day.", -118]],
};

// ---------------------------------------------------------------------------
// PT-26-003 Intranet — closed

const intranet: EngagementSpec = {
  code: "PT-26-003",
  title: "Intranet",
  subtitle: "Web application penetration test",
  type: "web_app",
  status: "closed",
  summary: "Annual test of the intranet after the move to the new content platform.",
  start: -283,
  end: -279,
  label: "internal",
  members: [["jonas", "lead"], ["aisha", "reviewer"]],
  systems: ["INTRA"],
  scope: [{ kind: "url", value: "https://intra.nordlys.example", notes: "Employee account.", system: "INTRA" }],
  fields: { approach: "Grey box" },
  created: -300,
  delivered: -272,
  closed: -180,
  sections: [
    { title: "Executive summary", role: "executive-summary", content: doc(p("The intranet holds up well. We found one cross-site scripting vulnerability in search and one missing frame protection; both are simple to fix."), cmp("severity-summary", {})) },
    { title: "Scope and approach", role: "scope", content: doc(cmp("scope-table", {})) },
    { title: "Summary of findings", role: "", content: doc(cmp("findings-table", {})) },
    { title: "Findings", role: "findings", content: doc(cmp("finding-details", {})) },
  ],
  findings: [
    {
      title: "Reflected cross-site scripting in search",
      severity: "medium",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N",
      cwe: "79",
      owasp: "A03:2021",
      system: "INTRA",
      affected: ["https://intra.nordlys.example/search?q="],
      template: "Reflected cross-site scripting",
      description: doc(p("The search term is written back into the results page without encoding.")),
      impact: doc(p("A link to a crafted search runs script as the employee who opens it.")),
      recommendation: doc(p("Encode the search term when writing it into the page.")),
      state: "ready",
      by: "jonas",
      created: -281,
      remediation: { status: "resolved", fixers: ["silje"], changed: -240, resolved: -240 },
      retests: [{ requestedBy: "silje", requestedAt: -245, requestNote: "Fixed in the platform update.", result: "passed", resultNote: "Search term is now encoded.", tester: "jonas", performedAt: -240 }],
    },
    {
      title: "Login page can be framed by other sites",
      severity: "low",
      cwe: "1021",
      owasp: "A05:2021",
      system: "INTRA",
      affected: ["https://intra.nordlys.example/login"],
      description: doc(p("The login page sends no frame-ancestors policy.")),
      recommendation: doc(p("Send Content-Security-Policy: frame-ancestors 'self'.")),
      state: "ready",
      by: "jonas",
      created: -280,
      remediation: { status: "resolved", fixers: ["silje"], changed: -230, resolved: -230 },
      retests: [{ requestedBy: "silje", requestedAt: -235, requestNote: "Header added.", result: "passed", tester: "jonas", performedAt: -230 }],
    },
    {
      title: "Outdated jQuery 1.12 detected",
      severity: "info",
      system: "INTRA",
      affected: ["/static/legacy/jquery-1.12.4.min.js"],
      description: doc(p("A vulnerable jQuery version is present on the server.")),
      state: "ready",
      by: "jonas",
      created: -280,
      remediation: { status: "false_positive", changed: -250, resolved: -250 },
      threads: [
        {
          visibility: "shared",
          resolved: true,
          comments: [
            ["silje", "This file is a leftover from the old platform. No page loads it, and we've deleted it now.", -252],
            ["jonas", "Confirmed: nothing references it. Marking as a false positive.", -250],
          ],
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// PT-27-001 Remote access VPN — planned

const vpn: EngagementSpec = {
  code: "PT-27-001",
  title: "Remote access VPN",
  subtitle: "External infrastructure penetration test",
  type: "external_network",
  status: "planned",
  summary: "Fjord Security tests the remote access VPN and the internet-facing perimeter after the firewall replacement.",
  start: 25,
  end: 29,
  vendor: true,
  label: "confidential",
  members: [["lars", "lead"], ["sofie", "tester"], ["ingrid", "reviewer"]],
  systems: ["VPN"],
  scope: [
    { kind: "host", value: "vpn.nordlys.example", notes: "Portal and gateway.", system: "VPN" },
    { kind: "ip_range", value: "198.51.100.0/26", notes: "Internet-facing range.", system: "VPN" },
    { kind: "other", value: "Social engineering of employees", notes: "Separate engagement.", inScope: false },
  ],
  fields: { approach: "Black box", cost_centre: "3300" },
  created: -9,
  findings: [],
};

// ---------------------------------------------------------------------------
// For customers: one delivered, one that has just begun

const fjellnett: EngagementSpec = {
  code: "FJELL-26-001",
  title: "Customer pages",
  subtitle: "Web application penetration test",
  type: "web_app",
  status: "delivered",
  customer: "FJELL",
  summary: "Grey-box test of the customer pages with two test customers, before the new invoices go live.",
  start: -31,
  end: -27,
  label: "confidential",
  members: [["ingrid", "lead"], ["aisha", "tester"]],
  systems: ["FNWEB"],
  scope: [
    { kind: "url", value: "https://min.fjellnett.example", notes: "Production. Two test customers.", system: "FNWEB" },
    { kind: "domain", value: "*.signin-provider.example", notes: "Sign-in, run by its supplier.", inScope: false },
  ],
  fields: { approach: "Grey box" },
  created: -44,
  delivered: -20,
  findings: [
    {
      title: "Grid invoices of other customers can be opened by number",
      severity: "high",
      cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
      cwe: "639",
      owasp: "A01:2021",
      system: "FNWEB",
      affected: ["GET /invoices/{number}/pdf"],
      description: doc(p("The invoice is fetched by its number alone. Whether it belongs to the customer who is signed in isn't checked, and the numbers follow each other.")),
      impact: doc(p("Anybody with an account can download the invoices of all 18 000 customers: name, address, metering point and consumption.")),
      steps: doc(p("Sign in as test customer A, open an invoice and count its number down by one. The invoice of another customer opens.")),
      recommendation: doc(p("Look the invoice up among those of the customer who is signed in, and answer 404 for all others.")),
      state: "ready",
      by: "aisha",
      created: -30,
      exploited: true,
      remediation: { status: "in_progress", fixers: ["kari"], ticket: "FN-212", changed: -12 },
    },
    {
      title: "Sessions stay valid after signing out",
      severity: "medium",
      cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:L/A:N",
      cwe: "613",
      owasp: "A07:2021",
      system: "FNWEB",
      affected: ["POST /logout"],
      description: doc(p("Signing out removes the cookie from the browser. The session itself stays open on the server for 14 days.")),
      impact: doc(p("A session that was copied, from a shared computer for one, goes on working after the customer signed out.")),
      recommendation: doc(p("End the session on the server when the customer signs out.")),
      state: "ready",
      by: "aisha",
      created: -29,
    },
    {
      title: "Error pages tell the version of the web framework",
      severity: "low",
      cwe: "209",
      owasp: "A05:2021",
      system: "FNWEB",
      affected: ["https://min.fjellnett.example/invoices/x"],
      description: doc(p("A malformed address gives an error page with the framework's name, version and part of the source path.")),
      recommendation: doc(p("Show an error page of your own, and keep the details in the log.")),
      state: "ready",
      by: "ingrid",
      created: -28,
      remediation: { status: "resolved", fixers: ["kari"], changed: -9, resolved: -9 },
      retests: [{ requestedBy: "kari", requestedAt: -11, requestNote: "We have our own error page now.", result: "passed", resultNote: "Nothing is told any more.", tester: "aisha", performedAt: -9 }],
    },
  ],
};

const kystkraft: EngagementSpec = {
  code: "KYST-26-001",
  title: "Outage API",
  subtitle: "API penetration test",
  type: "api",
  status: "active",
  customer: "KYST",
  summary: "The API that tells the website and three municipalities about outages, before more of them are connected.",
  start: -2,
  end: 6,
  vendor: true,
  label: "confidential",
  members: [["ingrid", "lead"], ["emil", "tester"]],
  systems: ["KKAPI"],
  scope: [{ kind: "api", value: "https://api.kystkraft.example/v1", notes: "Two keys: one for the website, one for a municipality.", system: "KKAPI" }],
  fields: { approach: "Grey box" },
  created: -18,
  findings: [
    {
      title: "Keys of municipalities can report outages for each other",
      severity: "medium",
      cwe: "863",
      owasp: "API5:2023",
      system: "KKAPI",
      affected: ["POST /v1/outages"],
      description: doc(p("The key says which municipality calls, but the area in the request is taken as it is.")),
      state: "draft",
      by: "emil",
      created: -1,
    },
  ],
};

// Its targets are in the asset inventory: inventory.ts links the findings and brings details along.
const aster: EngagementSpec = {
  code: "ASTER-26-001",
  title: "Portal and data centre",
  subtitle: "Internal and external penetration test",
  type: "internal_network",
  status: "active",
  customer: "ASTER",
  summary: "What can be reached from the internet and from the shops, and how far that leads in the data centre.",
  start: -4,
  end: 5,
  label: "confidential",
  members: [["ingrid", "lead"], ["jonas", "tester"], ["recon", "agent"]],
  systems: ["APORTAL", "AIDENT"],
  scope: [
    { kind: "url", value: "https://portal.aster.example", notes: "Production. Two test customers.", system: "APORTAL" },
    { kind: "domain", value: "accounts.aster.example" },
    { kind: "host", value: "10.42.16.24" },
    { kind: "host", value: "10.42.16.25" },
    { kind: "host", value: "10.42.33.47", notes: "Read only: the shops depend on it." },
    { kind: "ip_range", value: "10.42.16.0/20" },
    { kind: "ip_range", value: "10.42.48.0/20", notes: "Laptops of employees.", inScope: false },
  ],
  fields: { approach: "Grey box" },
  created: -20,
  findings: [
    {
      title: "Links to reset a password work more than once",
      severity: "high",
      cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:H/A:N",
      cwe: "640",
      owasp: "A07:2021",
      system: "APORTAL",
      affected: ["https://portal.aster.example/reset"],
      description: doc(p("The link in the email still works after the password was changed with it, for 24 hours.")),
      impact: doc(p("Whoever finds the link in an old email, or in the history of a shared computer, can take over the account.")),
      steps: doc(p("Ask for a new password, use the link, sign out, and open the same link again. It asks for another new password.")),
      recommendation: doc(p("Let a link work once, and end all sessions when the password changes.")),
      state: "in_review",
      by: "jonas",
      created: -3,
      tags: ["auth"],
    },
    {
      title: "The database answers to the whole data centre",
      severity: "medium",
      cvss: "CVSS:3.1/AV:A/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
      cwe: "284",
      system: "ACORE",
      affected: ["10.42.33.47:5432"],
      description: doc(p("PostgreSQL on db-03 accepts connections from every address in 10.42.16.0/20, not only from the servers that use it.")),
      impact: doc(p("One server that is taken over is enough to try passwords against the database of all shops.")),
      state: "draft",
      by: "jonas",
      created: -2,
    },
    {
      title: "Status page with names of internal servers",
      severity: "low",
      cwe: "200",
      system: "APORTAL",
      affected: ["10.42.16.24:8443"],
      description: doc(p("The status page on port 8443 lists every service with its internal name and version, without signing in.")),
      state: "triage",
      source: "agent",
      sourceDetail: "Recon agent",
      by: "recon",
      created: -1,
    },
  ],
};

export const ENGAGEMENTS: EngagementSpec[] = [intranet, scada, portal, payments, fjellnett, meter, kystkraft, vpn, aster];
