import { describe, expect, it } from "vitest";
import { docToMarkdown, fingerprint, readFindings, type DocNode } from "../src";
import { IMPORT_LIMITS, ImportError, detectImportTool, htmlToDoc, parseScan, textToDoc } from "../src/security/imports";
import { stopwatch } from "./worked";

const b64 = (s: string) => btoa(s);
const texts = (d: DocNode | null): string => {
  if (!d) return "";
  if (d.type === "text") return d.text ?? "";
  if (d.type === "hardBreak") return "\n";
  return (d.content ?? []).map(texts).join(d.type === "doc" || d.type.endsWith("List") ? "\n" : "");
};

// ---------------------------------------------------------------------------
// Fixtures (handwritten, shaped like the real exports)

const BURP = `<?xml version="1.0"?>
<!DOCTYPE issues [
<!ELEMENT issues (issue*)>
<!ATTLIST issues burpVersion CDATA "">
<!ATTLIST issues exportTime CDATA "">
<!ELEMENT issue (serialNumber, type, name, host, path, location, severity, confidence, issueBackground?, remediationBackground?, references?, vulnerabilityClassifications?, issueDetail?, remediationDetail?, requestresponse*)>
]>
<issues burpVersion="2025.1" exportTime="Mon Nov 10 10:00:00 CET 2026">
  <issue>
    <serialNumber>1</serialNumber>
    <type>1049088</type>
    <name>SQL injection</name>
    <host ip="203.0.113.10">https://portal.example.com</host>
    <path><![CDATA[/api/search]]></path>
    <location><![CDATA[/api/search [q parameter]]]></location>
    <severity>High</severity>
    <confidence>Firm</confidence>
    <issueBackground><![CDATA[<p>SQL injection vulnerabilities arise when user-controllable data is incorporated into database queries in an unsafe manner.</p>]]></issueBackground>
    <remediationBackground><![CDATA[<p>Use <b>parameterized queries</b>.</p>]]></remediationBackground>
    <references><![CDATA[<ul><li><a href="https://portswigger.net/web-security/sql-injection">SQL injection</a></li><li><a href="javascript:alert(1)">bad</a></li></ul>]]></references>
    <vulnerabilityClassifications><![CDATA[<ul><li><a href="https://cwe.mitre.org/data/definitions/89.html">CWE-89: Improper Neutralization of Special Elements used in an SQL Command</a></li></ul>]]></vulnerabilityClassifications>
    <issueDetail><![CDATA[The <b>q</b> parameter appears to be vulnerable to SQL injection attacks.]]></issueDetail>
    <requestresponse>
      <request method="GET" base64="true"><![CDATA[${b64("GET /api/search?q=1' HTTP/1.1\r\nHost: portal.example.com\r\n\r\n")}]]></request>
      <response base64="true"><![CDATA[${b64("HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\n\r\nsyntax error at or near \"'\"")}]]></response>
      <responseRedirected>false</responseRedirected>
    </requestresponse>
  </issue>
  <issue>
    <serialNumber>2</serialNumber>
    <type>1049088</type>
    <name>SQL injection</name>
    <host ip="203.0.113.10">https://portal.example.com</host>
    <path><![CDATA[/api/orders]]></path>
    <location><![CDATA[/api/orders [id parameter]]]></location>
    <severity>High</severity>
    <confidence>Certain</confidence>
    <issueBackground><![CDATA[<p>SQL injection vulnerabilities arise when user-controllable data is incorporated into database queries in an unsafe manner.</p>]]></issueBackground>
    <issueDetail><![CDATA[The <b>id</b> parameter is vulnerable.]]></issueDetail>
    <requestresponse>
      <request method="GET" base64="false"><![CDATA[GET /api/orders?id=1%27 HTTP/1.1
Host: portal.example.com]]></request>
      <response base64="true"><![CDATA[${b64("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n\r\n\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x10\x00\x00\x00\x10\x08\x06\x00\x00\x00\x1f\xf3\xffa\x00\x00\x00\x01\x00\x01")}]]></response>
    </requestresponse>
  </issue>
  <issue>
    <serialNumber>3</serialNumber>
    <type>16777984</type>
    <name>Strict transport security not enforced</name>
    <host ip="203.0.113.11">https://api.example.com</host>
    <path><![CDATA[/]]></path>
    <location><![CDATA[/]]></location>
    <severity>Low</severity>
    <confidence>Certain</confidence>
    <issueBackground><![CDATA[<p>The application fails to prevent users from connecting to it over unencrypted connections.</p>]]></issueBackground>
    <issueDetail><![CDATA[This issue was found in multiple locations under the reported path &amp; its children.]]></issueDetail>
    <vulnerabilityClassifications><![CDATA[<ul><li><a href="https://cwe.mitre.org/data/definitions/523.html">CWE-523: Unprotected Transport of Credentials</a></li></ul>]]></vulnerabilityClassifications>
  </issue>
  <issue>
    <serialNumber>4</serialNumber>
    <type>5245360</type>
    <name>Email addresses disclosed</name>
    <host ip="203.0.113.10">https://portal.example.com</host>
    <path><![CDATA[/about]]></path>
    <location><![CDATA[/about]]></location>
    <severity>False positive</severity>
    <confidence>Certain</confidence>
  </issue>
</issues>`;

const NESSUS = `<?xml version="1.0" ?>
<NessusClientData_v2>
<Policy><policyName>Internal network</policyName></Policy>
<Report name="Internal scan" xmlns:cm="http://www.nessus.org/cm">
<ReportHost name="10.20.0.5"><HostProperties><tag name="host-ip">10.20.0.5</tag><tag name="host-fqdn">vpn01.example.net</tag></HostProperties>
<ReportItem port="0" svc_name="general" protocol="tcp" severity="0" pluginID="19506" pluginName="Nessus Scan Information" pluginFamily="Settings"><description>Information about this scan.</description><risk_factor>None</risk_factor><plugin_output>Nessus version : 10.7</plugin_output></ReportItem>
<ReportItem port="445" svc_name="cifs" protocol="tcp" severity="2" pluginID="57608" pluginName="SMB Signing not required" pluginFamily="Misc."><cvss3_vector>CVSS:3.0/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N</cvss3_vector><description>Signing is not required on the remote SMB server.</description><risk_factor>Medium</risk_factor><solution>Enforce message signing in the host's configuration.</solution><synopsis>Signing is not required on the remote SMB server.</synopsis><see_also>https://support.microsoft.com/en-us/help/887429
http://www.nessus.org/u?df39b8b3</see_also></ReportItem>
<ReportItem port="443" svc_name="www" protocol="tcp" severity="4" pluginID="171340" pluginName="Fortinet FortiOS Heap-based Buffer Overflow (FG-IR-23-097)"><cve>CVE-2023-27997</cve><cvss3_vector>CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H</cvss3_vector><cvss_vector>CVSS2#AV:N/AC:L/Au:N/C:C/I:C/A:C</cvss_vector><xref>CWE:122</xref><risk_factor>Critical</risk_factor><synopsis>The remote device is affected by a heap-based buffer overflow.</synopsis><description>A heap-based buffer overflow in the SSL-VPN pre-authentication lets a remote attacker run code.</description><solution>Upgrade to FortiOS 7.2.5 or later.</solution><plugin_output>Installed version : 7.2.4&#10;Fixed version     : 7.2.5</plugin_output></ReportItem>
</ReportHost>
<ReportHost name="10.20.0.6"><HostProperties></HostProperties>
<ReportItem port="445" svc_name="cifs" protocol="tcp" severity="2" pluginID="57608" pluginName="SMB Signing not required" pluginFamily="Misc."><description>Signing is not required on the remote SMB server.</description><risk_factor>Medium</risk_factor><solution>Enforce message signing.</solution><synopsis>Signing is not required on the remote SMB server.</synopsis></ReportItem>
</ReportHost>
</Report>
</NessusClientData_v2>`;

const gitConfig = (matched: string, extra: Record<string, unknown> = {}) => ({
  "template-id": "git-config",
  "template-path": "http/exposures/configs/git-config.yaml",
  info: {
    name: "Git Config - Detect",
    author: ["pdteam"],
    tags: ["config", "git", "exposure"],
    description: "Git configuration was detected via the pattern /.git/config.",
    reference: ["https://github.com/arthaud/git-dumper"],
    severity: "medium",
    classification: { "cve-id": null, "cwe-id": ["cwe-200"], "cvss-metrics": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N", "cvss-score": 5.3 },
    remediation: "Remove the .git folder from the web root.",
  },
  type: "http",
  host: "https://portal.example.com",
  "matched-at": matched,
  request: `GET ${new URL(matched).pathname} HTTP/1.1\r\nHost: portal.example.com\r\n\r\n`,
  response: "HTTP/1.1 200 OK\r\n\r\n[core]\n\trepositoryformatversion = 0",
  ip: "203.0.113.10",
  timestamp: "2026-11-10T10:00:00Z",
  "matcher-status": true,
  ...extra,
});
const NUCLEI_ROWS = [
  gitConfig("https://portal.example.com/.git/config"),
  gitConfig("https://portal.example.com/app/.git/config"),
  {
    "template-id": "tech-detect",
    info: { name: "Wappalyzer Technology Detection", severity: "info" },
    host: "https://api.example.com",
    "matched-at": "https://api.example.com",
    "matcher-name": "nginx",
    "extracted-results": ["nginx/1.18.0"],
    type: "http",
    "matcher-status": true,
  },
  {
    "template-id": "CVE-2021-44228",
    info: {
      name: "Apache Log4j2 Remote Code Injection",
      severity: "critical",
      impact: "Full compromise of the server.",
      classification: { "cve-id": ["cve-2021-44228"], "cwe-id": ["cwe-502", "cwe-400"], "cvss-metrics": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H" },
      reference: "https://logging.apache.org/log4j/2.x/security.html",
    },
    host: "api.example.com:8443",
    "matched-at": "https://api.example.com:8443/login",
    "curl-command": "curl -X 'GET' -H 'X-Api-Version: ${jndi:ldap://x}' 'https://api.example.com:8443/login'",
    type: "http",
  },
];
const NUCLEI = [...NUCLEI_ROWS.map((r) => JSON.stringify(r)), "this line is not json", ""].join("\n");

const ZAP_JSON = JSON.stringify({
  "@programName": "ZAP",
  "@version": "2.15.0",
  "@generated": "Mon, 10 Nov 2026 10:00:00",
  site: [
    {
      "@name": "https://portal.example.com",
      "@host": "portal.example.com",
      "@port": "443",
      "@ssl": "true",
      alerts: [
        {
          pluginid: "40012",
          alertRef: "40012",
          alert: "Cross Site Scripting (Reflected)",
          name: "Cross Site Scripting (Reflected)",
          riskcode: "3",
          confidence: "2",
          riskdesc: "High (Medium)",
          desc: "<p>Cross-site Scripting (XSS) is an attack technique that involves echoing attacker-supplied code into a user's browser instance.</p>",
          instances: [
            { uri: "https://portal.example.com/search?q=%3Cscript%3E", method: "GET", param: "q", attack: "<scrIpt>alert(1);</scRipt>", evidence: "<scrIpt>alert(1);</scRipt>", otherinfo: "" },
          ],
          count: "1",
          solution: "<p>Phase: Architecture and Design</p><p>Use a vetted library or framework that does not allow this weakness to occur.</p>",
          otherinfo: "",
          reference: "<p>https://owasp.org/www-community/attacks/xss/</p><p>https://cwe.mitre.org/data/definitions/79.html</p>",
          cweid: "79",
          wascid: "8",
          sourceid: "1",
        },
        {
          pluginid: "10038",
          alertRef: "10038-1",
          alert: "Content Security Policy (CSP) Header Not Set",
          name: "Content Security Policy (CSP) Header Not Set",
          riskcode: "2",
          confidence: "3",
          riskdesc: "Medium (High)",
          desc: "<p>Content Security Policy (CSP) is an added layer of security.</p>",
          instances: [
            { uri: "https://portal.example.com/", method: "GET", param: "", attack: "", evidence: "", otherinfo: "" },
            { uri: "https://portal.example.com/login", method: "GET", param: "", attack: "", evidence: "", otherinfo: "" },
          ],
          solution: "<p>Ensure that your web server sets the Content-Security-Policy header.</p>",
          reference: "<p>https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP</p>",
          cweid: "693",
        },
        {
          pluginid: "10027",
          alert: "Information Disclosure - Suspicious Comments",
          name: "Information Disclosure - Suspicious Comments",
          riskcode: "0",
          confidence: "0",
          desc: "<p>The response appears to contain suspicious comments.</p>",
          instances: [{ uri: "https://portal.example.com/app.js", method: "GET" }],
          cweid: "-1",
        },
      ],
    },
  ],
});

const ZAP_XML = `<?xml version="1.0"?><OWASPZAPReport programName="ZAP" version="2.15.0" generated="Mon, 10 Nov 2026 10:00:00">
<site name="https://intranet.example.net" host="intranet.example.net" port="443" ssl="true"><alerts>
<alertitem><pluginid>10020</pluginid><alertRef>10020-1</alertRef><alert>Missing Anti-clickjacking Header</alert><name>Missing Anti-clickjacking Header</name><riskcode>2</riskcode><confidence>2</confidence><riskdesc>Medium (Medium)</riskdesc>
<desc>&lt;p&gt;The response does not protect against &amp;apos;ClickJacking&amp;apos; attacks &amp;amp; framing.&lt;/p&gt;</desc>
<instances><instance><uri>https://intranet.example.net/</uri><method>GET</method><param>x-frame-options</param><attack></attack><evidence></evidence></instance></instances>
<count>1</count><solution>&lt;p&gt;Set the X-Frame-Options header.&lt;/p&gt;</solution><reference>&lt;p&gt;https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Frame-Options&lt;/p&gt;</reference><cweid>1021</cweid></alertitem>
</alerts></site></OWASPZAPReport>`;

const SARIF = JSON.stringify({
  version: "2.1.0",
  $schema: "https://json.schemastore.org/sarif-2.1.0.json",
  runs: [
    {
      tool: {
        driver: {
          name: "CodeQL",
          rules: [
            {
              id: "js/sql-injection",
              name: "SqlInjection",
              shortDescription: { text: "Database query built from user-controlled sources" },
              fullDescription: { text: "Building a database query from user-controlled sources is vulnerable to insertion of malicious code by the user." },
              help: { text: "Use prepared statements or an ORM." },
              helpUri: "https://codeql.github.com/codeql-query-help/javascript/js-sql-injection/",
              properties: { tags: ["security", "external/cwe/cwe-089"], "security-severity": "8.8", precision: "high" },
            },
            { id: "js/unused-local-variable", shortDescription: { text: "Unused variable" }, defaultConfiguration: { level: "note" }, properties: { tags: ["maintainability"] } },
          ],
        },
      },
      results: [
        {
          ruleId: "js/sql-injection",
          ruleIndex: 0,
          message: { text: "This query depends on a user-provided value." },
          locations: [{ physicalLocation: { artifactLocation: { uri: "src/routes/orders.js" }, region: { startLine: 42, snippet: { text: "db.query(`SELECT * FROM orders WHERE id = ${req.params.id}`)" } } } }],
        },
        {
          ruleId: "js/sql-injection",
          ruleIndex: 0,
          message: { text: "This query depends on a user-provided value." },
          locations: [{ physicalLocation: { artifactLocation: { uri: "src/routes/search.js" }, region: { startLine: 17 } } }],
        },
        { ruleId: "js/unused-local-variable", level: "note", message: { text: "Unused variable x." }, locations: [{ physicalLocation: { artifactLocation: { uri: "src/util.js" }, region: { startLine: 3 } } }] },
        { ruleId: "js/sql-injection", message: { text: "Reviewed." }, suppressions: [{ kind: "inSource" }], locations: [{ physicalLocation: { artifactLocation: { uri: "src/legacy.js" }, region: { startLine: 9 } } }] },
      ],
    },
  ],
});

// ---------------------------------------------------------------------------

describe("Burp Suite", () => {
  const r = parseScan("burp", BURP);

  it("groups issue types per host and skips false positives", () => {
    expect(r.tool).toBe("burp");
    expect(r.issues.map((i) => i.title)).toEqual(["SQL injection", "Strict transport security not enforced"]);
    expect(r.skipped).toBe(1);
    const sqli = r.issues[0]!;
    expect(sqli.affected).toEqual(["https://portal.example.com/api/search [q parameter]", "https://portal.example.com/api/orders [id parameter]"]);
    expect(sqli.fingerprint).toBe(fingerprint(["burp", "1049088", "https://portal.example.com"]));
  });

  it("keeps the issues of extensions apart, which all have the same type", () => {
    const issue = (name: string, path: string) => `<issue><type>134217728</type><name>${name}</name><host>https://portal.example.com</host><location>${path}</location><severity>Low</severity><confidence>Firm</confidence></issue>`;
    const { issues } = parseScan("burp", `<issues>${issue("Old jQuery", "/a")}${issue("Secret in a script", "/b")}${issue("Old jQuery", "/c")}</issues>`);
    expect(issues.map((i) => [i.title, i.affected.length])).toEqual([["Old jQuery", 2], ["Secret in a script", 1]]);
  });

  it("maps severity, confidence, CWE and references", () => {
    const [sqli, hsts] = r.issues;
    expect(sqli).toMatchObject({ severity: "high", confidence: "certain", cwe: "89", ruleId: "1049088", cvssVector: "" });
    expect(sqli!.references).toEqual(["https://portswigger.net/web-security/sql-injection"]);
    expect(hsts).toMatchObject({ severity: "low", confidence: "certain", cwe: "523" });
  });

  it("decodes base64 requests and responses and keeps per-location detail with the evidence", () => {
    const [first, second] = r.issues[0]!.evidence;
    expect(first).toMatchObject({ kind: "http", caption: "https://portal.example.com/api/search [q parameter]" });
    expect(first!.request).toContain("GET /api/search?q=1' HTTP/1.1");
    expect(first!.response).toContain('syntax error at or near "\'"');
    expect(first!.body).toBe("The q parameter appears to be vulnerable to SQL injection attacks.");
    expect(second!.request).toContain("GET /api/orders?id=1%27");
    expect(second!.response).toMatch(/Content-Type: image\/png\r\n\r\n\[binary body, \d+ bytes\]$/);
  });

  it("puts background and detail together in the description of a single-location issue", () => {
    const sqli = r.issues[0]!;
    expect(texts(sqli.description)).not.toContain("q parameter appears");
    expect(texts(sqli.recommendation)).toBe("Use parameterized queries.");
    const hsts = r.issues[1]!;
    expect(texts(hsts.description)).toContain("over unencrypted connections");
    expect(texts(hsts.description)).toContain("the reported path & its children");
  });
});

describe("Nessus", () => {
  it("groups plugins across hosts and leaves out informational items", () => {
    const r = parseScan("nessus", NESSUS);
    expect(r.issues.map((i) => i.ruleId)).toEqual(["171340", "57608"]);
    expect(r.skipped).toBe(1);
    expect(r.warnings.join(" ")).toMatch(/1 informational item was left out/);
    const smb = r.issues[1]!;
    expect(smb.severity).toBe("medium");
    expect(smb.affected).toEqual(["10.20.0.5:445/tcp (vpn01.example.net)", "10.20.0.6:445/tcp"]);
    expect(smb.cvssVector).toBe("CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N");
    expect(smb.references).toEqual(["https://support.microsoft.com/en-us/help/887429", "http://www.nessus.org/u?df39b8b3"]);
    expect(smb.fingerprint).toBe(fingerprint(["nessus", "57608", ""]));
  });

  it("reads CVE, CWE, CVSS and plugin output", () => {
    const forti = parseScan("nessus", NESSUS).issues[0]!;
    expect(forti).toMatchObject({ severity: "critical", cwe: "122", cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" });
    expect(forti.references).toContain("https://www.cve.org/CVERecord?id=CVE-2023-27997");
    expect(forti.evidence[0]).toMatchObject({ kind: "text", caption: "10.20.0.5:443/tcp (vpn01.example.net)", body: "Installed version : 7.2.4\nFixed version     : 7.2.5" });
    expect(texts(forti.description)).toContain("heap-based buffer overflow");
    expect(texts(forti.recommendation)).toBe("Upgrade to FortiOS 7.2.5 or later.");
  });

  it("keeps informational items when asked", () => {
    const r = parseScan("nessus", NESSUS, { includeInformational: true });
    expect(r.issues).toHaveLength(3);
    expect(r.issues[2]).toMatchObject({ ruleId: "19506", severity: "info", affected: ["10.20.0.5 (vpn01.example.net)"] });
    expect(r.skipped).toBe(0);
  });
});

describe("Nuclei", () => {
  it("reads JSON Lines, groups per template and host, and counts bad lines", () => {
    const r = parseScan("nuclei", NUCLEI);
    expect(r.issues.map((i) => i.ruleId)).toEqual(["CVE-2021-44228", "git-config", "tech-detect:nginx"]);
    expect(r.skipped).toBe(1);
    expect(r.warnings[0]).toMatch(/1 line could not be read/);
    const git = r.issues[1]!;
    expect(git).toMatchObject({ severity: "medium", cwe: "200", cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N" });
    expect(git.affected).toEqual(["https://portal.example.com/.git/config", "https://portal.example.com/app/.git/config"]);
    expect(git.evidence).toHaveLength(2);
    expect(git.evidence[0]).toMatchObject({ kind: "http", caption: "https://portal.example.com/.git/config" });
    expect(git.evidence[0]!.response).toContain("repositoryformatversion");
    expect(texts(git.recommendation)).toBe("Remove the .git folder from the web root.");
    expect(git.fingerprint).toBe(fingerprint(["nuclei", "git-config", "https://portal.example.com"]));
  });

  it("maps classification, matcher names and extracted results", () => {
    const r = parseScan("nuclei", NUCLEI);
    const log4j = r.issues[0]!;
    expect(log4j).toMatchObject({ severity: "critical", cwe: "502", cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H" });
    expect(log4j.references).toEqual(["https://www.cve.org/CVERecord?id=CVE-2021-44228", "https://logging.apache.org/log4j/2.x/security.html"]);
    expect(texts(log4j.impact)).toBe("Full compromise of the server.");
    expect(log4j.evidence[0]!.body).toContain("curl -X 'GET'");
    const tech = r.issues[2]!;
    expect(tech).toMatchObject({ title: "Wappalyzer Technology Detection (nginx)", severity: "info" });
    expect(tech.evidence[0]).toMatchObject({ kind: "text", body: "Extracted: nginx/1.18.0" });
  });

  it("reads the JSON array export the same way", () => {
    const r = parseScan("nuclei", JSON.stringify(NUCLEI_ROWS));
    expect(r.issues.map((i) => i.ruleId)).toEqual(["CVE-2021-44228", "git-config", "tech-detect:nginx"]);
    expect(r.skipped).toBe(0);
  });
});

describe("OWASP ZAP", () => {
  it("reads the JSON report", () => {
    const r = parseScan("zap", ZAP_JSON);
    expect(r.issues.map((i) => i.title)).toEqual(["Cross Site Scripting (Reflected)", "Content Security Policy (CSP) Header Not Set"]);
    expect(r.skipped).toBe(1); // confidence 0 = false positive
    const xss = r.issues[0]!;
    expect(xss).toMatchObject({ severity: "high", confidence: "firm", cwe: "79", ruleId: "40012" });
    expect(xss.references).toEqual(["https://owasp.org/www-community/attacks/xss/", "https://cwe.mitre.org/data/definitions/79.html"]);
    expect(xss.evidence[0]).toMatchObject({ kind: "text", caption: "GET https://portal.example.com/search?q=%3Cscript%3E" });
    expect(xss.evidence[0]!.body).toContain("Parameter: q\nAttack: <scrIpt>alert(1);</scRipt>");
    expect(texts(xss.recommendation)).toBe("Phase: Architecture and Design\nUse a vetted library or framework that does not allow this weakness to occur.");
    const csp = r.issues[1]!;
    expect(csp).toMatchObject({ severity: "medium", cwe: "693", ruleId: "10038-1" });
    expect(csp.affected).toEqual(["https://portal.example.com/", "https://portal.example.com/login"]);
    expect(csp.evidence).toEqual([]);
  });

  it("reads the XML report and decodes its escaped HTML once", () => {
    const r = parseScan("zap", ZAP_XML);
    expect(r.issues).toHaveLength(1);
    const cj = r.issues[0]!;
    expect(cj).toMatchObject({ severity: "medium", cwe: "1021", ruleId: "10020-1", affected: ["https://intranet.example.net/"] });
    expect(texts(cj.description)).toBe("The response does not protect against 'ClickJacking' attacks & framing.");
    expect(cj.references).toEqual(["https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Frame-Options"]);
  });
});

describe("SARIF", () => {
  it("groups results per rule with file:line locations", () => {
    const r = parseScan("sarif", SARIF);
    expect(r.issues.map((i) => i.ruleId)).toEqual(["js/sql-injection", "js/unused-local-variable"]);
    expect(r.skipped).toBe(1); // suppressed in source
    const sqli = r.issues[0]!;
    expect(sqli).toMatchObject({ severity: "high", cwe: "89", title: "Database query built from user-controlled sources" });
    expect(sqli.affected).toEqual(["src/routes/orders.js:42", "src/routes/search.js:17"]);
    expect(sqli.references).toEqual(["https://codeql.github.com/codeql-query-help/javascript/js-sql-injection/"]);
    expect(sqli.evidence[0]!.body).toContain("db.query(`SELECT * FROM orders");
    expect(texts(sqli.recommendation)).toBe("Use prepared statements or an ORM.");
    expect(sqli.fingerprint).toBe(fingerprint(["sarif", "js/sql-injection", "codeql"]));
    expect(r.issues[1]).toMatchObject({ severity: "low", cwe: "" });
  });
});

describe("htmlToDoc", () => {
  const d = htmlToDoc(
    `<p>Hello <b>bold</b>, <strong>strong</strong>, <i>it</i> <em>em</em> and <code>run()</code></p>` +
      `<ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul><ol><li>First</ol>` +
      `<pre>line1\n  line2</pre><h2>A heading</h2>Loose text<br>after a <a href="https://example.com/a?b=1&amp;c=2">link</a> ` +
      `and <a href="javascript:alert(1)">a bad one</a><script>alert(1)</script><style>p { color: red }</style>` +
      `<p>&amp; &lt;tag&gt; &#169; &#x2014; &quot;q&quot; &unknown; &#0;</p><table><tr><td>cell</td></tr></table>`,
  );
  const blocks = d.content!;

  it("keeps paragraphs and inline marks", () => {
    expect(blocks[0]).toEqual({
      type: "paragraph",
      content: [
        { type: "text", text: "Hello " },
        { type: "text", text: "bold", marks: [{ type: "bold" }] },
        { type: "text", text: ", " },
        { type: "text", text: "strong", marks: [{ type: "bold" }] },
        { type: "text", text: ", " },
        { type: "text", text: "it", marks: [{ type: "italic" }] },
        { type: "text", text: " " },
        { type: "text", text: "em", marks: [{ type: "italic" }] },
        { type: "text", text: " and " },
        { type: "text", text: "run()", marks: [{ type: "code" }] },
      ],
    });
  });

  it("builds nested and ordered lists", () => {
    expect(blocks[1]!.type).toBe("bulletList");
    expect(blocks[1]!.content).toHaveLength(2);
    const second = blocks[1]!.content![1]!;
    expect(second.content!.map((n) => n.type)).toEqual(["paragraph", "bulletList"]);
    expect(texts(second.content![1]!)).toBe("Nested");
    expect(blocks[2]).toMatchObject({ type: "orderedList", content: [{ type: "listItem" }] });
  });

  it("turns pre into a code block and headings into bold paragraphs", () => {
    expect(blocks[3]).toEqual({ type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "line1\n  line2" }] });
    expect(blocks[4]).toEqual({ type: "paragraph", content: [{ type: "text", text: "A heading", marks: [{ type: "bold" }] }] });
  });

  it("keeps http(s) links only and drops scripts and styles", () => {
    const para = blocks[5]!;
    expect(para.content![0]).toEqual({ type: "text", text: "Loose text" });
    expect(para.content![1]).toEqual({ type: "hardBreak" });
    expect(para.content).toContainEqual({ type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://example.com/a?b=1&c=2" } }] });
    expect(JSON.stringify(d)).not.toContain("javascript:");
    expect(texts(para)).toContain("and a bad one");
    expect(JSON.stringify(d)).not.toContain("alert(1)");
    expect(JSON.stringify(d)).not.toContain("color: red");
  });

  it("decodes entities and keeps unknown ones as written", () => {
    expect(texts(blocks[6]!)).toBe("& <tag> © — \"q\" &unknown; �");
    expect(texts(blocks[7]!)).toBe("cell");
  });

  it("copes with unclosed tags and empty input", () => {
    expect(htmlToDoc("<p>one<p>two").content!.map(texts)).toEqual(["one", "two"]);
    expect(htmlToDoc("<ul><li>a<li>b</ul>").content![0]!.content).toHaveLength(2);
    expect(htmlToDoc("")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(htmlToDoc("<b><i>x</b>y").content![0]!.content![0]).toEqual({ type: "text", text: "x", marks: [{ type: "bold" }, { type: "italic" }] });
  });

  it("never lets code combine with other marks", () => {
    expect(htmlToDoc("<b><code>x</code></b>").content![0]!.content![0]).toEqual({ type: "text", text: "x", marks: [{ type: "code" }] });
  });
});

describe("textToDoc", () => {
  it("splits paragraphs, keeps line breaks and recognises bullet lists", () => {
    const d = textToDoc("Line one\nLine two\n\nSecond paragraph\r\n\r\n- a\n- b\n\n\n");
    expect(d.content!.map((n) => n.type)).toEqual(["paragraph", "paragraph", "bulletList"]);
    expect(d.content![0]!.content).toEqual([{ type: "text", text: "Line one" }, { type: "hardBreak" }, { type: "text", text: "Line two" }]);
    expect(d.content![2]!.content).toHaveLength(2);
    expect(textToDoc("   ")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });
});

describe("safety and limits", () => {
  // Each of these once took seconds to minutes: time that grew with the square of the length.
  const long = 50_000;
  it.each<[string, () => unknown]>([
    ["spaces before a letter, in HTML", () => htmlToDoc(`<p>${" ".repeat(long)}x</p>`)],
    ["spaces before a letter, in text", () => textToDoc(`- a${" ".repeat(long)}x`)],
    ["tags that never end", () => htmlToDoc('<a "'.repeat(long / 4))],
    ["line breaks", () => htmlToDoc("<br>".repeat(long / 4))],
    ["nothing but line breaks, in a Burp file", () => parseScan("burp", `<issues><issue><severity>High</severity><name>x</name><host>h</host><issueBackground><![CDATA[${"<br>".repeat(long)}]]></issueBackground></issue></issues>`)],
    ["slashes in a Burp host", () => parseScan("burp", `<issues><issue><severity>High</severity><name>x</name><host>${"/".repeat(200_000)}x</host><path>/</path></issue></issues>`)],
    ["paragraphs that close twice", () => htmlToDoc("x</p>".repeat(long / 5))],
    ["spaces in a finding file", () => readFindings(`# A${" ".repeat(long)}b\n\n## Impact${" ".repeat(long)}c\n\ntext`, "a.md")],
    ["bold spaces, written out", () => docToMarkdown({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: `a${" ".repeat(long)}b` }] }] })],
  ])("reads long runs quickly: %s", (_, read) => {
    const worked = stopwatch();
    read();
    expect(worked()).toBeLessThan(2000);
  });

  it("refuses entity declarations (XXE, billion laughs)", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE issues [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><issues><issue><name>&xxe;</name></issue></issues>`;
    expect(() => parseScan("burp", xxe)).toThrow(ImportError);
    expect(() => parseScan("burp", xxe)).toThrow(/entities/);
    const laughs = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]><NessusClientData_v2>&lol2;</NessusClientData_v2>`;
    expect(() => parseScan("nessus", laughs)).toThrow(/entities/);
  });

  it("never expands undeclared entity references", () => {
    const xml = BURP.replace("<name>Strict transport security not enforced</name>", "<name>&xxe; transport</name>");
    const r = parseScan("burp", xml);
    expect(r.issues.map((i) => i.title)).toContain("&xxe; transport");
  });

  it("stays fast and bounded on hostile HTML", () => {
    const worked = stopwatch();
    expect(texts(htmlToDoc("<a" + "b".repeat(200_000)))).toHaveLength(200_002);
    htmlToDoc("<a x='>".repeat(50_000));
    htmlToDoc("<1".repeat(100_000) + ">");
    const deep = htmlToDoc("<ul><li>".repeat(20_000) + "deep");
    expect(JSON.stringify(deep)).toContain("deep");
    expect(worked()).toBeLessThan(2000);
  });

  it("rejects files over the size limit", () => {
    const huge = " ".repeat(IMPORT_LIMITS.maxChars + 1);
    expect(() => parseScan("sarif", huge)).toThrow(/larger than 25 MB/);
  });

  it("caps the number of issues and keeps the most severe", () => {
    const rows = ["info", "low", "critical", "medium", "high"].map((s, k) => JSON.stringify({ "template-id": `t${k}`, info: { name: `T${k}`, severity: s }, host: "https://a.example.com", "matched-at": "https://a.example.com/" }));
    const r = parseScan("nuclei", rows.join("\n"), { maxIssues: 2 });
    expect(r.issues.map((i) => i.severity)).toEqual(["critical", "high"]);
    expect(r.skipped).toBe(3);
    expect(r.warnings.join(" ")).toMatch(/Only the 2 most severe/);
  });

  it("truncates long fields and caps evidence per issue", () => {
    const rows = Array.from({ length: 12 }, (_, k) => gitConfig(`https://portal.example.com/p${k}/.git/config`, { response: "x".repeat(70_000) }));
    const issue = parseScan("nuclei", rows.map((r) => JSON.stringify(r)).join("\n")).issues[0]!;
    expect(issue.affected).toHaveLength(12);
    expect(issue.evidence).toHaveLength(IMPORT_LIMITS.maxEvidence + 1);
    expect(issue.evidence[0]!.response.length).toBeLessThan(IMPORT_LIMITS.maxField + 100);
    expect(issue.evidence[0]!.response).toMatch(/… truncated \(4,464 more characters\)$/);
    expect(issue.evidence[IMPORT_LIMITS.maxEvidence]!.body).toBe("2 more instances in the scanner export were not attached.");
  });
});

describe("detectImportTool", () => {
  it("recognises each format from its content", () => {
    expect(detectImportTool("issues.xml", BURP)).toBe("burp");
    expect(detectImportTool("scan.xml", NESSUS)).toBe("nessus");
    expect(detectImportTool("results.txt", NUCLEI)).toBe("nuclei");
    expect(detectImportTool("results.json", JSON.stringify(NUCLEI_ROWS))).toBe("nuclei");
    expect(detectImportTool("report.json", ZAP_JSON)).toBe("zap");
    expect(detectImportTool("report.xml", ZAP_XML)).toBe("zap");
    expect(detectImportTool("codeql.json", SARIF)).toBe("sarif");
  });

  it("falls back on the extension and gives up otherwise", () => {
    expect(detectImportTool("scan.nessus", "garbage")).toBe("nessus");
    expect(detectImportTool("x.sarif", "")).toBe("sarif");
    expect(detectImportTool("x.jsonl", "")).toBe("nuclei");
    expect(detectImportTool("other.xml", "<foo/>")).toBeNull();
    expect(detectImportTool("notes.txt", "hello")).toBeNull();
    expect(detectImportTool("data.json", '{"a":1}')).toBeNull();
  });
});

describe("malformed input", () => {
  const bad: [Parameters<typeof parseScan>[0], string, RegExp][] = [
    ["burp", "", /empty/],
    ["burp", "hello", /isn't XML/],
    ["burp", "<issues><issue>", /isn't valid XML/],
    ["burp", NESSUS, /Burp Suite XML export/],
    ["nessus", BURP, /Nessus export/],
    ["zap", "{bad json", /isn't valid JSON/],
    ["zap", '{"runs": []}', /ZAP report/],
    ["zap", "<foo/>", /ZAP XML report/],
    ["sarif", '{"runs": 5}', /SARIF/],
    ["sarif", '{"version": "1.0.0", "runs": []}', /isn't supported/],
    ["sarif", "[1,2", /isn't valid JSON/],
    ["nuclei", "nonsense\nmore nonsense", /Nuclei/],
    ["nuclei", "[oops", /isn't valid JSON/],
  ];
  it.each(bad)("%s rejects %j with a readable message", (tool, text, message) => {
    expect(() => parseScan(tool, text)).toThrow(ImportError);
    expect(() => parseScan(tool, text)).toThrow(message);
  });

  it("tolerates odd shapes without crashing", () => {
    expect(parseScan("zap", JSON.stringify({ site: { "@name": "https://x.example.com", alerts: [{ riskcode: 3, instances: "x" }, null, 5] } })).issues).toEqual([]);
    expect(parseScan("sarif", JSON.stringify({ version: "2.1.0", runs: [null, { tool: 5, results: [{ ruleId: "r", level: "error" }, "x"] }] })).issues).toMatchObject([{ ruleId: "r", severity: "high", affected: ["SARIF"] }]);
    expect(() => parseScan("nuclei", JSON.stringify([{ "template-id": "x" }, { info: {} }, 7]))).toThrow(/Nuclei/);
    expect(parseScan("nuclei", JSON.stringify([NUCLEI_ROWS[2], { "template-id": "x" }, { info: {} }, 7])).skipped).toBe(3);
    expect(parseScan("burp", "<issues/>").issues).toEqual([]);
  });
});
