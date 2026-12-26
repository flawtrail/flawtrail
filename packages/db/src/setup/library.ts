import { build, type DocNode } from "@flawtrail/core";

// The shared library a fresh installation starts with: finding templates for
// the weaknesses testers write up again and again, test methodologies as
// checklists, and report snippets. All text is original.

const { b, callout, code, doc, p, ul } = build;

export interface TemplateSpec {
  title: string;
  category: string;
  severity: string;
  cvssVector: string;
  cwe: string;
  owasp: string;
  description: DocNode;
  impact: DocNode;
  recommendation: DocNode;
  references: string[];
  tags: string[];
}

export const FINDING_TEMPLATES: TemplateSpec[] = [
  {
    title: "Broken object level authorization (IDOR)",
    category: "Access control",
    severity: "high",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
    cwe: "639",
    owasp: "A01:2021",
    description: doc(
      p("The application looks up objects by an identifier taken from the request and returns them without checking that they belong to the signed-in user. Changing the identifier in the URL or request body returns another user's data."),
    ),
    impact: doc(p("Any authenticated user can read the data of every other user. Identifiers that are sequential or otherwise predictable let an attacker collect all records with a simple script.")),
    recommendation: doc(
      ul(
        "Authorize every object access on the server: fetch the object through the signed-in user's relationships (for example WHERE owner_id = :current_user) rather than by identifier alone.",
        "Return the same response for objects that don't exist and objects that belong to someone else, so identifiers can't be probed.",
        "Add automated tests that request another user's objects for every endpoint that takes an identifier.",
      ),
    ),
    references: ["https://owasp.org/Top10/A01_2021-Broken_Access_Control/", "https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html"],
    tags: ["web", "api", "authorization"],
  },
  {
    title: "SQL injection",
    category: "Injection",
    severity: "critical",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
    cwe: "89",
    owasp: "A03:2021",
    description: doc(p("User input is concatenated into a database query without parameterisation. Crafted input changes the structure of the query.")),
    impact: doc(p("An attacker can read and modify any data the database account can reach, and depending on the database configuration run commands on the database server.")),
    recommendation: doc(
      ul(
        "Use parameterised queries or the ORM's query builder for every query; never build SQL with string concatenation.",
        "Run the application with a database account that has only the privileges it needs.",
        "Validate input against an allow-list where the expected format is known (identifiers, sort columns).",
      ),
    ),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html"],
    tags: ["web", "api", "injection"],
  },
  {
    title: "Stored cross-site scripting",
    category: "Injection",
    severity: "medium",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N",
    cwe: "79",
    owasp: "A03:2021",
    description: doc(p("Input saved by one user is later included in pages shown to other users without output encoding. Script in the saved value runs in the other users' browsers.")),
    impact: doc(p("An attacker can act as any user who views the affected page: read what they see, perform actions on their behalf, or show them a fake sign-in form.")),
    recommendation: doc(
      ul(
        "Encode output for the context it is written into (HTML body, attribute, JavaScript, URL). Use the template engine's automatic escaping and avoid raw-HTML features.",
        "Where rich text is required, sanitise it with a maintained allow-list sanitiser.",
        "Set a Content-Security-Policy that blocks inline script as defence in depth.",
      ),
    ),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html"],
    tags: ["web", "xss"],
  },
  {
    title: "Reflected cross-site scripting",
    category: "Injection",
    severity: "medium",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N",
    cwe: "79",
    owasp: "A03:2021",
    description: doc(p("A request parameter is written back into the response without output encoding. A link containing script runs that script in the victim's browser when opened.")),
    impact: doc(p("An attacker who gets a user to open a crafted link can act as that user in the application.")),
    recommendation: doc(p("Encode all output for its context and set a Content-Security-Policy that blocks inline script.")),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html"],
    tags: ["web", "xss"],
  },
  {
    title: "Server-side request forgery",
    category: "Injection",
    severity: "high",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:N/A:N",
    cwe: "918",
    owasp: "A10:2021",
    description: doc(p("The server fetches a URL supplied by the user. The destination is not restricted, so the server can be made to request internal addresses.")),
    impact: doc(p("An attacker can reach services that are only exposed internally, including cloud metadata endpoints that hand out credentials.")),
    recommendation: doc(
      ul(
        "Allow only the destinations the feature needs (an allow-list of hosts), resolved and checked after DNS resolution.",
        "Block link-local, loopback and private address ranges, and require IMDSv2 or equivalent on cloud instances.",
        "Run outbound fetches through an egress proxy with its own allow-list.",
      ),
    ),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html"],
    tags: ["web", "api", "cloud"],
  },
  {
    title: "Missing rate limiting on authentication",
    category: "Authentication",
    severity: "medium",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N",
    cwe: "307",
    owasp: "A07:2021",
    description: doc(p("The sign-in endpoint accepts an unlimited number of attempts. Neither the account nor the source address is slowed down or locked after repeated failures.")),
    impact: doc(p("Attackers can guess passwords at high speed and try leaked passwords from other breaches against every account (credential stuffing).")),
    recommendation: doc(
      ul(
        "Limit failed attempts per account and per source address, with increasing delays rather than permanent lockout.",
        "Offer and encourage multi-factor authentication.",
        "Alert on bursts of failed sign-ins.",
      ),
    ),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html"],
    tags: ["web", "api", "authentication"],
  },
  {
    title: "Insufficient session expiration",
    category: "Authentication",
    severity: "low",
    cvssVector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:L/A:N",
    cwe: "613",
    owasp: "A07:2021",
    description: doc(p("Sessions stay valid for a long time without activity, and signing out does not invalidate the session on the server.")),
    impact: doc(p("A session token captured from a shared computer, a log file or a proxy stays usable long after the user has left.")),
    recommendation: doc(p("Expire sessions after a period of inactivity appropriate to the data (for example 30 minutes), set an absolute lifetime, and invalidate the session server-side on sign-out.")),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html"],
    tags: ["web", "session"],
  },
  {
    title: "Default credentials",
    category: "Authentication",
    severity: "high",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
    cwe: "1392",
    owasp: "A07:2021",
    description: doc(p("An administrative interface accepts the vendor's documented default username and password.")),
    impact: doc(p("Anyone who can reach the interface gets full administrative control of the component.")),
    recommendation: doc(
      ul(
        "Change the default credentials now and store the new ones in the password vault.",
        "Make credential changes part of the installation checklist for every new component.",
        "Restrict management interfaces to an administration network.",
      ),
    ),
    references: [],
    tags: ["infrastructure", "authentication"],
  },
  {
    title: "Weak TLS configuration",
    category: "Cryptography",
    severity: "low",
    cvssVector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N",
    cwe: "326",
    owasp: "A02:2021",
    description: doc(p("The server accepts outdated protocol versions (TLS 1.0 or 1.1) or weak cipher suites.")),
    impact: doc(p("An attacker in a privileged network position may be able to downgrade connections and decrypt or tamper with traffic. Outdated protocols also fail most compliance baselines.")),
    recommendation: doc(p("Allow only TLS 1.2 and 1.3 with AEAD cipher suites (AES-GCM, ChaCha20-Poly1305), and enable HTTP Strict Transport Security.")),
    references: ["https://ssl-config.mozilla.org/"],
    tags: ["infrastructure", "tls"],
  },
  {
    title: "Missing security headers",
    category: "Configuration",
    severity: "info",
    cvssVector: "",
    cwe: "693",
    owasp: "A05:2021",
    description: doc(p("Responses lack common security headers: Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options and a frame policy.")),
    impact: doc(p("The headers don't prevent vulnerabilities by themselves, but they limit the damage of cross-site scripting, clickjacking and downgrade attacks.")),
    recommendation: doc(
      ul(
        "Strict-Transport-Security: max-age=31536000; includeSubDomains",
        "Content-Security-Policy with no 'unsafe-inline' for scripts",
        "X-Content-Type-Options: nosniff",
        "Content-Security-Policy frame-ancestors 'none' (or X-Frame-Options: DENY)",
      ),
    ),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html"],
    tags: ["web", "headers"],
  },
  {
    title: "Verbose error messages",
    category: "Configuration",
    severity: "low",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
    cwe: "209",
    owasp: "A05:2021",
    description: doc(p("Error responses include stack traces, framework versions, file paths or SQL fragments.")),
    impact: doc(p("The details help an attacker map the technology stack and tune further attacks.")),
    recommendation: doc(p("Return a generic error with a correlation id to the client and log the details on the server.")),
    references: [],
    tags: ["web", "api"],
  },
  {
    title: "Outdated component with known vulnerabilities",
    category: "Components",
    severity: "medium",
    cvssVector: "",
    cwe: "1395",
    owasp: "A06:2021",
    description: doc(p("The application uses a version of a third-party component with published vulnerabilities.")),
    impact: doc(p("Depends on the vulnerability. Public exploits for known issues are often available within days of disclosure.")),
    recommendation: doc(p("Upgrade to a supported version and add dependency scanning to the build so new advisories are caught automatically.")),
    references: [],
    tags: ["components"],
  },
  {
    title: "Sensitive data in logs",
    category: "Data protection",
    severity: "medium",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:N/A:N",
    cwe: "532",
    owasp: "A09:2021",
    description: doc(p("Application logs contain personal data or secrets: tokens, passwords, card data or national identity numbers.")),
    impact: doc(p("Everyone with access to the logs, and every system the logs are shipped to, can read the data. Logs are usually kept longer and protected less than the primary database.")),
    recommendation: doc(p("Remove the sensitive values at the source, mask them in the logging framework as a safety net, and purge what has already been collected.")),
    references: ["https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html"],
    tags: ["privacy", "logging"],
  },
  {
    title: "Insecure storage of tokens on the device",
    category: "Mobile",
    severity: "medium",
    cvssVector: "CVSS:3.1/AV:L/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
    cwe: "922",
    owasp: "",
    description: doc(p("The mobile app stores long-lived credentials in plain application storage instead of the platform keystore.")),
    impact: doc(p("Malware with storage access, a device backup or a forensic copy of the device exposes the token and with it the user's account.")),
    recommendation: doc(p("Keep tokens in the Android Keystore or iOS Keychain, prefer short-lived access tokens, and exclude credential files from backups.")),
    references: ["https://mas.owasp.org/MASVS/"],
    tags: ["mobile"],
  },
  {
    title: "Exposed API documentation",
    category: "Configuration",
    severity: "info",
    cvssVector: "",
    cwe: "200",
    owasp: "API9:2023",
    description: doc(p("Interactive API documentation (Swagger UI or similar) is reachable from the internet.")),
    impact: doc(p("The documentation hands attackers a complete map of the API, including internal and deprecated endpoints.")),
    recommendation: doc(p("Serve API documentation only to internal networks or authenticated developers, and keep the inventory of exposed endpoints up to date.")),
    references: [],
    tags: ["api"],
  },
];

// ---------------------------------------------------------------------------
// Checklists

export interface ChecklistSpec {
  name: string;
  description: string;
  items: { ref: string; section: string; title: string; guidance: string }[];
}

const wstg = (ref: string, section: string, title: string, guidance = "") => ({ ref: `WSTG-${ref}`, section, title, guidance });

export const CHECKLISTS: ChecklistSpec[] = [
  {
    name: "Web application (OWASP WSTG)",
    description: "The core of the OWASP Web Security Testing Guide, for most web application tests.",
    items: [
      wstg("INFO-02", "Information gathering", "Fingerprint the web server"),
      wstg("INFO-05", "Information gathering", "Review page content for information leakage", "Comments, metadata, source maps."),
      wstg("CONF-02", "Configuration", "Test application platform configuration"),
      wstg("CONF-05", "Configuration", "Enumerate administrative interfaces"),
      wstg("CONF-07", "Configuration", "Test HTTP Strict Transport Security"),
      wstg("CONF-12", "Configuration", "Test Content Security Policy"),
      wstg("IDNT-04", "Identity management", "Test account enumeration and guessable accounts"),
      wstg("ATHN-02", "Authentication", "Test for default credentials"),
      wstg("ATHN-03", "Authentication", "Test for weak lock-out mechanism"),
      wstg("ATHN-04", "Authentication", "Test for bypassing the authentication schema"),
      wstg("ATHN-09", "Authentication", "Test for weak password change or reset functionality"),
      wstg("ATHZ-01", "Authorization", "Test directory traversal and file include"),
      wstg("ATHZ-02", "Authorization", "Test for bypassing the authorization schema"),
      wstg("ATHZ-03", "Authorization", "Test for privilege escalation"),
      wstg("ATHZ-04", "Authorization", "Test for insecure direct object references", "Every endpoint that takes an id, with a second account."),
      wstg("SESS-02", "Session management", "Test cookie attributes"),
      wstg("SESS-03", "Session management", "Test for session fixation"),
      wstg("SESS-05", "Session management", "Test for cross-site request forgery"),
      wstg("SESS-06", "Session management", "Test for logout functionality"),
      wstg("SESS-07", "Session management", "Test session timeout"),
      wstg("INPV-01", "Input validation", "Test for reflected cross-site scripting"),
      wstg("INPV-02", "Input validation", "Test for stored cross-site scripting"),
      wstg("INPV-05", "Input validation", "Test for SQL injection"),
      wstg("INPV-12", "Input validation", "Test for command injection"),
      wstg("INPV-18", "Input validation", "Test for server-side template injection"),
      wstg("INPV-19", "Input validation", "Test for server-side request forgery"),
      wstg("ERRH-01", "Error handling", "Test for improper error handling"),
      wstg("CRYP-01", "Cryptography", "Test for weak transport layer security"),
      wstg("BUSL-01", "Business logic", "Test business logic data validation"),
      wstg("BUSL-05", "Business logic", "Test number of times a function can be used"),
      wstg("BUSL-08", "Business logic", "Test upload of unexpected file types"),
      wstg("CLNT-09", "Client side", "Test for clickjacking"),
    ],
  },
  {
    name: "API (OWASP API Security Top 10)",
    description: "Authorization-heavy testing for REST and GraphQL APIs.",
    items: [
      { ref: "API1", section: "Authorization", title: "Object level authorization on every endpoint that takes an id", guidance: "Test with two accounts of the same role and of different tenants." },
      { ref: "API1", section: "Authorization", title: "Object ids in bodies, headers and nested objects", guidance: "" },
      { ref: "API2", section: "Authentication", title: "Token validation: signature, expiry, audience, algorithm", guidance: "Try alg:none, expired tokens and tokens from another environment." },
      { ref: "API2", section: "Authentication", title: "Credential endpoints are rate limited", guidance: "" },
      { ref: "API3", section: "Authorization", title: "Responses return only the properties the caller may see", guidance: "" },
      { ref: "API3", section: "Authorization", title: "Mass assignment of properties the caller may not set", guidance: "Add role, owner, price, status fields to write requests." },
      { ref: "API4", section: "Resource consumption", title: "Page size, upload size and query complexity limits", guidance: "" },
      { ref: "API5", section: "Authorization", title: "Function level authorization on administrative endpoints", guidance: "Call admin routes with a normal user token." },
      { ref: "API6", section: "Business flows", title: "Sensitive business flows cannot be automated or abused", guidance: "Refunds, transfers, sign-up bonuses." },
      { ref: "API7", section: "Injection", title: "Server-side request forgery in URL parameters and webhooks", guidance: "" },
      { ref: "API8", section: "Configuration", title: "CORS, error handling, TLS and security headers", guidance: "" },
      { ref: "API9", section: "Inventory", title: "Old versions, staging hosts and documentation endpoints", guidance: "" },
      { ref: "API10", section: "Integrations", title: "Data from third-party APIs and webhooks is validated and authenticated", guidance: "Check webhook signatures and replay protection." },
    ],
  },
  {
    name: "Mobile app (OWASP MASVS)",
    description: "Storage, network, platform and resilience checks for Android and iOS apps.",
    items: [
      { ref: "MASVS-STORAGE-1", section: "Storage", title: "Sensitive data is stored only in the platform keystore", guidance: "" },
      { ref: "MASVS-STORAGE-2", section: "Storage", title: "No sensitive data in logs, backups or the clipboard", guidance: "" },
      { ref: "MASVS-CRYPTO-1", section: "Cryptography", title: "Strong, current cryptography; no hard-coded keys", guidance: "" },
      { ref: "MASVS-AUTH-1", section: "Authentication", title: "Session and token handling", guidance: "" },
      { ref: "MASVS-AUTH-2", section: "Authentication", title: "Biometric and local authentication bound to the keystore", guidance: "" },
      { ref: "MASVS-NETWORK-1", section: "Network", title: "TLS everywhere, with correct certificate validation", guidance: "Try a proxy CA the device trusts and one it doesn't." },
      { ref: "MASVS-NETWORK-2", section: "Network", title: "Certificate pinning where required", guidance: "" },
      { ref: "MASVS-PLATFORM-1", section: "Platform", title: "Exported components and deep links are protected", guidance: "" },
      { ref: "MASVS-PLATFORM-2", section: "Platform", title: "WebViews don't expose JavaScript bridges to untrusted content", guidance: "" },
      { ref: "MASVS-CODE-1", section: "Code", title: "Third-party libraries are current", guidance: "" },
      { ref: "MASVS-RESILIENCE-1", section: "Resilience", title: "Root/jailbreak and tamper detection, if required by the threat model", guidance: "" },
    ],
  },
];

// ---------------------------------------------------------------------------
// Snippets (narrative blocks for report sections)

export const SNIPPETS = [
  {
    name: "Production testing notice",
    description: "For tests run against live systems.",
    tags: ["scope"],
    content: doc(
      callout("warning", p(b("Testing in production. "), "Testing was carried out against the production environment with the owner's written approval. Destructive tests (denial of service, mass data changes) were excluded.")),
    ),
  },
  {
    name: "Grey-box approach",
    description: "Describes the testers' starting point.",
    tags: ["methodology"],
    content: doc(
      p("The test was performed as a grey-box test: the testers had ordinary user accounts and the API documentation, but no access to source code or infrastructure. This simulates an attacker who has signed up as a customer or taken over a customer's account."),
    ),
  },
  {
    name: "Limitations",
    description: "Standard caveat about the time-boxed nature of testing.",
    tags: ["methodology"],
    content: doc(
      p("A penetration test is time-boxed and shows the state of the system at the time of testing. The absence of a finding does not mean the system is free of vulnerabilities in that area."),
    ),
  },
  {
    name: "Retest summary",
    description: "Opening paragraph for a retest report.",
    tags: ["retest"],
    content: doc(p("This report covers the retest of findings from the original assessment. Each finding was retested with the same technique that found it. Findings the owners have not reported as fixed were not retested.")),
  },
  {
    name: "Test accounts used",
    description: "Lists the accounts the testers were given.",
    tags: ["scope"],
    content: doc(p("The following accounts were provided for testing:"), ul("Customer A (private customer, one metering point)", "Customer B (business customer, three metering points)")),
  },
];

export { code };
