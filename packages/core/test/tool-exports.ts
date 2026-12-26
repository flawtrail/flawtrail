// Exports as SysReptor and Ghostwriter write them, for the tests here and in
// the web app. Made up, about Nordlys Energi, from a description of the
// formats: nothing is copied from either product.

export const VECTOR = "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N";

export const PROJECT_ID = "5e1f2c84-7d0b-4a53-9a57-1f1d7c0f2b11";
export const DESIGN_ID = "0b6f4f0e-31a5-4c0e-8a83-6f0f5f1b9c22";

const FIELDS = [
  { id: "title", type: "string", label: "Title" },
  { id: "cvss", type: "cvss", label: "CVSS" },
  { id: "severity", type: "enum", label: "Severity", choices: [{ value: "critical", label: "Critical" }, { value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }, { value: "info", label: "Info" }] },
  { id: "summary", type: "markdown", label: "Summary" },
  { id: "description", type: "markdown", label: "Description" },
  { id: "impact", type: "markdown", label: "Impact" },
  { id: "proof_of_concept", type: "markdown", label: "Proof of concept" },
  { id: "recommendation", type: "markdown", label: "Recommendation" },
  { id: "short_recommendation", type: "string", label: "In short" },
  { id: "affected_components", type: "list", label: "Affected components", items: { type: "string", label: "Component" } },
  { id: "references", type: "list", label: "References", items: { type: "string", label: "Reference" } },
  { id: "cwe", type: "cwe", label: "CWE" },
  { id: "owasp_top10_2021", type: "enum", label: "OWASP Top 10", choices: [{ value: "A01_2021", label: "A01:2021 - Broken Access Control" }, { value: "A02_2021", label: "A02:2021 - Cryptographic Failures" }] },
  { id: "fix_effort", type: "enum", label: "Effort to fix", choices: [{ value: "s", label: "A day" }, { value: "l", label: "A quarter" }] },
  { id: "customer_statement", type: "markdown", label: "What Nordlys Energi says" },
  { id: "retest_status", type: "enum", label: "Retest status", choices: [{ value: "open", label: "Still open" }, { value: "resolved", label: "Resolved" }] },
  { id: "tested_by", type: "user", label: "Tested by" },
  { id: "logged", type: "boolean", label: "Seen in the log" },
  { id: "accounts", type: "list", label: "Accounts used", items: { type: "object", label: "Account", properties: [{ id: "user", type: "string", label: "User name" }, { id: "role", type: "enum", label: "Role", choices: [{ value: "c", label: "Customer" }] }] } },
];

export const sysreptorProject = (o: Record<string, unknown> = {}) => ({
  format: "projects/v2",
  id: PROJECT_ID,
  created: "2025-03-03T08:00:00Z",
  name: "Customer portal 2025",
  language: "en-US",
  tags: ["portal"],
  members: [{ id: "u1", roles: ["pentester"] }],
  report_data: { title: "Customer portal", executive_summary: "The portal is in fair shape." },
  project_type: { format: "projecttypes/v2", id: DESIGN_ID, name: "Pentest", finding_fields: FIELDS },
  sections: [{ id: "executive_summary", status: "finished" }],
  findings: [
    {
      id: "f2", status: "finished", order: 2, template: null,
      data: { title: "Session cookie without Secure", cvss: "n/a", severity: "low", summary: null, description: "The cookie `sid` also goes over plain HTTP.", recommendation: "Set `Secure`.", affected_components: [], references: [], cwe: null, owasp_top10_2021: null, retest_status: "open" },
    },
    {
      id: "f1", status: "in-progress", order: 1, template: null,
      data: {
        title: "Any customer can read another customer's meter readings",
        cvss: VECTOR,
        severity: "high",
        summary: "The API checks *who* you are, not **what is yours**.",
        description: '# Where\n\nIn `GET /v2/meters/{id}`.\n\n![Readings of customer B](/images/name/readings%20of%20b.png){width="60%"}\n\n| Role | Allowed |\n|---|---|\n| Customer | yes |',
        impact: "Every reading of 214 000 households.\n\nThe full list is in [the log](/files/name/requests.pdf).",
        proof_of_concept: "1. Sign in as customer A\n2. Ask for the meter of B:\n\n```http highlight-manual\nGET /v2/meters/§§8841§§ HTTP/1.1\nHost: api.nordlys.example\n```\n\n![](/images/name/proof.png)",
        recommendation: "Check on the server whose meter it is.",
        short_recommendation: "Check ownership.",
        affected_components: ["https://api.nordlys.example/v2/meters/*", "https://portal.nordlys.example"],
        references: ["https://owasp.org/API-Security/", "Internal guideline 7"],
        cwe: "CWE-639",
        owasp_top10_2021: "A01_2021",
        fix_effort: "s",
        customer_statement: "Planned for **May**.\n\n## Next\n\nA new gateway.",
        retest_status: null,
        tested_by: "8f0e1a52-0000-4000-8000-000000000000",
        logged: true,
        accounts: [{ user: "kari.a", role: "c" }, { user: "ola.b", role: "c" }],
        added_later: "Not in the design anymore.",
      },
    },
  ],
  notes: [{ id: "n1", title: "To do" }],
  images: [{ id: "i1", name: "readings of b.png" }, { id: "i2", name: "proof.png" }],
  files: [{ id: "a1", name: "requests.pdf" }],
  comments: [],
  ...o,
});

export const TEMPLATE_ID = "9d5c2f7a-55aa-4b0f-9f0e-2a1c3b4d5e6f";

export const sysreptorTemplate = (o: Record<string, unknown> = {}) => ({
  format: "templates/v2",
  id: TEMPLATE_ID,
  tags: ["web", "tls"],
  translations: [
    { id: "t1", is_main: true, language: "en-US", status: "finished", data: { title: "Weak TLS configuration", cvss: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N", description: "The server accepts TLS 1.0.\n\n![Scan](/images/name/scan.png)", recommendation: "Turn it off.", references: ["https://ssl-config.mozilla.org/"], cwe: "CWE-326" } },
    { id: "t2", is_main: false, language: "nb-NO", status: "finished", data: { title: "Svak TLS-konfigurasjon", description: "Serveren godtar TLS 1.0." } },
    { id: "t3", is_main: false, language: "de-DE", status: "finished", data: { title: "Schwache TLS-Konfiguration" } },
  ],
  images: [{ id: "i1", name: "scan.png" }],
  ...o,
});

export const ghostwriterReport = (o: Record<string, unknown> = {}) => ({
  title: "Nordlys Energi internal test",
  tags: ["internal"],
  complete: false,
  client: { name: "Nordlys Energi AS", short_name: "Nordlys" },
  project: { name: "Internal network 2025", start_date: "2025-05-05" },
  severities: [
    { severity: "Severe", weight: 1 },
    { severity: "High", weight: 2 },
    { severity: "Moderate", weight: 3 },
    { severity: "Low", weight: 4 },
    { severity: "Best Practice", weight: 5 },
  ],
  evidence: [
    { id: 41, friendly_name: "Ticket cracked", caption: "The password of svc_scada", path: "evidence/7/cracked.png", description: "" },
    { id: 42, friendly_name: "Nmap & more", caption: "Open ports", path: "evidence/7/nmap.txt", description: "" },
    { id: 43, friendly_name: "Unused shot", caption: "", path: "evidence/7/unused.png", description: "" },
  ],
  findings: [
    {
      id: 11, position: 1, ordering: 0, complete: true, assigned_to: "Jonas",
      title: "Service accounts can be kerberoasted",
      severity: "Severe",
      finding_type: "Network",
      cvss_score: 6.5,
      cvss_vector: VECTOR,
      description: '<h2>Background</h2><p>Any user of <strong>{{.client}}</strong> can ask for a ticket, see {{.ref Ticket cracked}}.</p><p>{{.Ticket cracked}}</p><p>{{.caption Ticket cracked}}</p><table><thead><tr><th>Account</th><th>Group</th></tr></thead><tbody><tr><td>svc_scada</td><td>Domain Admins</td></tr></tbody></table>',
      impact: "<p>Full control of the domain.</p><ul><li>SCADA<ul><li>historian</li></ul></li><li>Mail</li></ul>",
      mitigation: '<p>Use <a href="https://learn.microsoft.com/gmsa">gMSA</a>, not <a href="javascript:alert(1)">this</a>.</p>',
      recommendation: "<p>copy</p>",
      replication_steps: '<ol><li><p>Scan</p><p>{{.Nmap &amp; more}}</p></li><li>Ask for a ticket</li></ol><pre><code class="language-bash">GetUserSPNs.py nordlys.example/kari\n# {{7*7}}</code></pre>',
      host_detection_techniques: "<p>Event <code>4769</code> with RC4.</p>",
      network_detection_techniques: "",
      references: '<ul><li><a href="https://attack.mitre.org/techniques/T1558/003/">T1558.003</a></li><li>https://a.example/x_y_z</li><li>The green book</li></ul>',
      finding_guidance: "<p>Mention the {{ project.start_date }} of the test.</p>",
      affected_entities: "<p>dc01.nordlys.example</p><p>dc02.nordlys.example<br>10.20.0.7</p>",
      tags: ["ad", "kerberos"],
      extra_fields: { attack_path: "<p>Phish</p><p>Roast</p>", cwe: "CWE-521", in_scope: true, nothing: null },
    },
    { id: 12, title: "SMB signing is off", severity: "Best Practice", finding_type: "Network", cvss_score: 0.0, cvss_vector: "", description: "First line\nsecond line\n\n- one\n- two", impact: "", mitigation: "", recommendation: "", replication_steps: "", references: "", finding_guidance: "", affected_entities: "", tags: [], extra_fields: {} },
  ],
  observations: [{ id: 1, title: "Backups are tested every week", description: "<p>Good.</p>" }],
  totals: { findings: 2 },
  ...o,
});

const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
export const LIBRARY_HEAD = ["id", "severity", "cvss_score", "cvss_vector", "finding_type", "title", "description", "impact", "mitigation", "replication_steps", "host_detection_techniques", "network_detection_techniques", "references", "finding_guidance", "tags", "extra_fields"];
export const ghostwriterLibrary = (separator = ",", rows: Record<string, string>[] = [
  { id: "1", severity: "High", cvss_score: "6.5", cvss_vector: VECTOR, finding_type: "Web", title: 'Reflected "XSS"', description: "<p>First,\nsecond; third</p>\r\n<p>More</p>", mitigation: "<p>Encode</p>", finding_guidance: "<p>Pick the right context.</p>", tags: "xss,web", extra_fields: '{"cwe": "79"}' },
  { id: "2", severity: "Low", cvss_score: "0.0", finding_type: "Network", title: "LLMNR is on", description: "Plain text of {{.client}}", tags: "", extra_fields: "{}" },
]) => `\uFEFF${[LIBRARY_HEAD, ...rows.map((r) => LIBRARY_HEAD.map((h) => r[h] ?? ""))].map((r) => r.map(cell).join(separator)).join("\r\n")}\r\n`;
