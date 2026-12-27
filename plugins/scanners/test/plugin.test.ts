import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ImportResultOutput } from "@flawtrail/plugin-kit";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const NMAP = fixture("nmap.xml");
const TESTSSL = fixture("testssl.json");
const PRETTY = fixture("testssl-pretty.json");
const OPENVAS = fixture("openvas.xml");
const QUALYS = { scan: fixture("qualys-scan.xml"), report: fixture("qualys-report.xml"), csv: fixture("qualys.csv"), was: fixture("qualys-was.xml") };
const NEXPOSE = fixture("nexpose.xml");
const ACUNETIX = fixture("acunetix.xml");
const NETSPARKER = fixture("netsparker.xml");
const INVICTI = fixture("invicti-enterprise.xml");
const NIKTO = { xml: fixture("nikto.xml"), json: fixture("nikto.json"), old: fixture("nikto-2.5.json") };
const PROWLER = { json: fixture("prowler.ocsf.json"), csv: fixture("prowler.csv") };
const SCOUTSUITE = fixture("scoutsuite_results_aws-123456789012.js");
const PINGCASTLE = fixture("pingcastle.xml");

let plugin: Awaited<ReturnType<typeof testPlugin>>;
beforeAll(async () => {
  plugin = await testPlugin(fileURLToPath(new URL("..", import.meta.url)));
});
afterAll(closeSandboxes);

const read = (importer: string, text: string | Record<string, string>, informational = false) => plugin.import(importer, "scan", text, informational);
const byRule = (r: ImportResultOutput, rule: string) => {
  const issue = r.issues.find((i) => i.rule === rule);
  if (!issue) throw new Error(`No ${rule} in ${r.issues.map((i) => i.rule).join(", ")}`);
  return issue;
};
const rules = (r: ImportResultOutput) => r.issues.map((i) => `${i.severity} ${i.rule}`).sort();

it("asks for nothing", () => {
  expect(plugin.manifest).toMatchObject({ permissions: [], hosts: [], settings: [] });
});

describe("recognising a file", () => {
  // What Flawtrail does (apps/web/server/utils/plugins/files.ts), after its own scanners had their turn.
  const recognise = (text: string) => {
    const head = text.slice(0, 64 * 1024);
    const root = /^(?:\s|<\?[^>]*>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)*<([\w.:-]+)/.exec(head)?.[1] ?? "";
    return plugin.manifest.importers.filter((i) => i.detect.root.includes(root) || i.detect.contains.some((c) => head.includes(c))).map((i) => i.id);
  };
  it.each([
    ["nmap", NMAP],
    ["testssl", TESTSSL],
    ["testssl", PRETTY],
    ["testssl", JSON.stringify(JSON.parse(TESTSSL))],
    ["testssl", JSON.stringify(JSON.parse(PRETTY), null, 2)],
    ["openvas", OPENVAS],
    ["openvas", `<get_reports_response status="200" status_text="OK">${OPENVAS}</get_reports_response>`],
    ["qualys", QUALYS.scan],
    ["qualys", QUALYS.report],
    ["qualys", QUALYS.csv],
    ["qualys", QUALYS.csv.replaceAll('"', "")],
    ["qualys", QUALYS.csv.replaceAll('","', '";"')],
    ["qualys", QUALYS.was],
    ["nexpose", NEXPOSE],
    ["acunetix", ACUNETIX],
    ["invicti", NETSPARKER],
    ["invicti", INVICTI],
    ["nikto", NIKTO.xml],
    ["nikto", NIKTO.json],
    ["nikto", JSON.stringify(JSON.parse(NIKTO.json))],
    ["nikto", NIKTO.old],
    ["prowler", PROWLER.json],
    ["prowler", JSON.stringify(JSON.parse(PROWLER.json))],
    ["prowler", PROWLER.csv],
    ["scoutsuite", SCOUTSUITE],
    ["pingcastle", PINGCASTLE],
  ])("%s, and nothing else", (id, text) => expect(recognise(text)).toEqual([id]));

  it("leaves the files of other scanners alone", () => {
    for (const other of [
      `<?xml version="1.0"?><issues burpVersion="2025.1"><issue><name>x</name></issue></issues>`,
      `<?xml version="1.0"?><NessusClientData_v2><Report name="x"><ReportHost name="192.0.2.1"/></Report></NessusClientData_v2>`,
      `<?xml version="1.0"?><OWASPZAPReport version="2.16"><site name="https://example.com"/></OWASPZAPReport>`,
      `<report name="jacoco"><sessioninfo id="x"/></report>`,
      `{"template-id":"tls-version","info":{"name":"TLS version","severity":"info"},"host":"example.com","ip":"192.0.2.1","port":"443"}`,
      `{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"x","rules":[{"id":"js/xss"}]}},"results":[]}]}`,
      `{"@version":"2.16","site":[{"@name":"https://example.com","alerts":[]}]}`,
      `{"version":"15.0.0","vulnerabilities":[{"id":"1","name":"x","severity":"High"}]}`,
      `{"SchemaVersion":2,"Results":[{"Target":"x","Vulnerabilities":[{"VulnerabilityID":"CVE-2026-1"}]}]}`,
      `{"data":[{"ObjectIdentifier":"S-1-5-21-1","Aces":[{"PrincipalSID":"S-1-5-32"}],"Properties":{"name":"x"}}],"meta":{"type":"users"}}`,
      `{"log":{"entries":[{"request":{"method":"GET","url":"https://example.com/"}}]}}`,
      `[{"metadata":{"event_code":"x","product":{"name":"Other","vendor_name":"Other"}},"status_code":"FAIL"}]`,
      `Title,Severity,Host\nSomething,High,192.0.2.1`,
    ])
      expect(recognise(other)).toEqual([]);
  });
});

describe("Nmap", () => {
  it("makes findings of weaknesses, not of ports", async () => {
    const r = await read("nmap", NMAP);
    expect(rules(r)).toEqual([
      "critical vulners:apache httpd",
      "high smb-vuln-ms17-010:CVE-2017-0143",
      "high snmp-community",
      expect.stringMatching(/^high ssl-heartbleed:the heartbleed bug/),
      "low certificate-self-signed",
      "low exposed-cleartext",
      "low exposed-databases",
      "low exposed-files",
      "low exposed-remote-control",
      "low http-methods",
      "low tls-old",
      "medium certificate-expired",
      "medium certificate-weak",
      "medium ftp-anonymous",
      "medium smb-signing",
      "medium tls-weak",
    ]);
    expect(r).toMatchObject({ skipped: 1, warnings: ["The list of 9 open ports on 2 hosts was left out. Include informational issues to import it."] });
  });

  it("says where, what the script saw and what to do", async () => {
    const r = await read("nmap", NMAP);
    expect(byRule(r, "smb-vuln-ms17-010:CVE-2017-0143")).toMatchObject({
      title: "Remote Code Execution vulnerability in Microsoft SMBv1 servers (ms17-010)",
      affected: ["192.0.2.11 (files.example.net)"],
      references: ["https://www.cve.org/CVERecord?id=CVE-2017-0143", "https://technet.microsoft.com/en-us/library/security/ms17-010.aspx"],
      evidence: [{ caption: "smb-vuln-ms17-010 on 192.0.2.11 (files.example.net)", text: expect.stringContaining("Risk factor: HIGH") }],
    });
    expect(byRule(r, "ftp-anonymous")).toMatchObject({ affected: ["192.0.2.10:21/tcp (portal.example.com)"], recommendation: expect.stringContaining("anonymous login off") });
    expect(byRule(r, "vulners:apache httpd")).toMatchObject({ title: "Apache httpd has known vulnerabilities", references: [expect.stringContaining("CVE-2021-42013"), expect.stringContaining("CVE-2021-41773")] });
    expect(byRule(r, "exposed-cleartext")).toMatchObject({ affected: ["192.0.2.10:21/tcp (portal.example.com)", "192.0.2.11:23/tcp (files.example.net)"], evidence: [{ text: expect.stringMatching(/23\/tcp +telnet +\(guessed from the port number\)/) }] });
  });

  it("lists the open ports when asked", async () => {
    const r = await read("nmap", NMAP, true);
    const list = byRule(r, "open-ports");
    expect(list).toMatchObject({ severity: "info", affected: ["192.0.2.10 (portal.example.com)", "192.0.2.11 (files.example.net)"] });
    expect(list.evidence[0]!.text).toContain("443/tcp    http over TLS Apache httpd 2.4.49");
    // Neither the host that is down nor the filtered port.
    expect(list.evidence[0]!.text).not.toMatch(/192\.0\.2\.12|8080/);
    expect(r).toMatchObject({ skipped: 0, warnings: [] });
  });

  const host = (address: string, inside: string, status = `<status state="up"/>`) => `<host>${status}<address addr="${address}" addrtype="ipv4"/>${inside}</host>`;
  const port = (inside: string, id = 443) => `<ports><port protocol="tcp" portid="${id}"><state state="open"/>${inside}</port></ports>`;
  const file = (...hosts: string[]) => `<nmaprun scanner="nmap" start="1772438400">${hosts.join("")}<runstats><finished exit="success"/></runstats></nmaprun>`;
  const vulnerable = (key: string, title: string, state: string, more = "") => `<table key="${key}"><elem key="title">${title}</elem><elem key="state">${state}</elem>${more}</table>`;

  it("puts the same problem on several hosts together", async () => {
    const script = `<script id="ssl-poodle" output="SSL POODLE&#xa;    State: VULNERABLE">${vulnerable("CVE-2014-3566", "SSL POODLE information leak", "VULNERABLE")}</script>`;
    const r = await read("nmap", file(...Array.from({ length: 30 }, (_, i) => host(`192.0.2.${i + 1}`, port(script)))));
    expect(rules(r)).toEqual(["medium ssl-poodle:CVE-2014-3566"]);
    expect(r.issues[0]!.affected).toHaveLength(30);
    expect(r.issues[0]!.evidence).toHaveLength(10);
    expect(r.issues[0]!.evidence[9]!.text).toContain("21 more places");
  });

  it("keeps the vulnerabilities of one script apart, with their own risk", async () => {
    const output = "VULNERABLE:&#xa;  Logjam&#xa;    State: VULNERABLE&#xa;    Risk factor: Low&#xa;  Weak group&#xa;    State: LIKELY VULNERABLE&#xa;    Risk factor: High&#xa;  Safe&#xa;    State: NOT VULNERABLE";
    const r = await read("nmap", file(host("192.0.2.1", port(`<script id="ssl-dh-params" output="${output}">${vulnerable("CVE-2015-4000", "Logjam", "VULNERABLE")}${vulnerable("NMAP-1", "Weak group", "LIKELY VULNERABLE")}${vulnerable("NMAP-2", "Safe", "NOT VULNERABLE")}</script>`))));
    expect(rules(r)).toEqual(["high ssl-dh-params:weak group", "low ssl-dh-params:CVE-2015-4000"]);
    expect(byRule(r, "ssl-dh-params:weak group").description).toContain("likely, not certain");
    const scored = await read("nmap", file(host("192.0.2.1", port(`<script id="x" output="">${vulnerable("CVE-2020-0001", "Scored", "VULNERABLE (Exploitable)", `<table key="scores"><elem key="CVSSv2">10.0 (HIGH)</elem></table>`)}</script>`))));
    expect(rules(scored)).toEqual(["critical x:CVE-2020-0001"]);
  });

  it("shortens titles that explain everything, and renews old links", async () => {
    const heartbleed = (await read("nmap", NMAP)).issues.find((i) => i.rule.startsWith("ssl-heartbleed:"))!;
    expect(heartbleed.title).toBe("The Heartbleed Bug is a serious vulnerability in the popular OpenSSL cryptographic software library");
    expect(heartbleed.description).toContain("It allows for stealing information");
    expect(heartbleed.references).toEqual(["https://www.cve.org/CVERecord?id=CVE-2014-0160", "http://www.openssl.org/news/secadv_20140407.txt"]);
  });

  it("knows logins that shouldn't work", async () => {
    const accounts = `<script id="http-default-accounts" output="[Cacti] at /&#xa;  admin:admin"><table key="Cacti"><elem key="path">/</elem><table key="credentials"><table><elem key="username">admin</elem><elem key="password">admin</elem></table></table></table></script>`;
    const mongo = (output: string) => `<script id="mongodb-databases" output="${output}"/>`;
    expect(rules(await read("nmap", file(host("192.0.2.1", port(accounts)), host("192.0.2.2", port(mongo("ok = 1&#xa;  databases&#xa;    1&#xa;      sizeOnDisk = 83886080"))))))).toEqual(["high default-password", "high mongodb-open"]);
    expect(rules(await read("nmap", file(host("192.0.2.2", port(mongo("ok = 0&#xa;  errmsg = command listDatabases requires authentication"))))))).toEqual([]);
  });

  it("reads Masscan, which has no status, and a scan without results", async () => {
    expect((await read("nmap", file(host("192.0.2.1", port("", 23), "")), true)).issues.map((i) => i.rule)).toEqual(["open-ports"]);
    expect(await read("nmap", file())).toEqual({ issues: [], skipped: 0, warnings: ["The scan found no open ports."] });
  });

  it("isn't fooled by what a scanned server says", async () => {
    const banner = "Evil &lt;script&gt; &#x1b;[31m\u202egnp.exe\u200b &#0; ".repeat(40);
    const r = await read("nmap", file(host("192.0.2.1", port(`<service name="constructor" product="${banner}" version="x" method="probed"/><script id="toString" output="VULNERABLE"/><script id="ftp-anon" output="Anonymous FTP login allowed ${banner}"/>`))), true);
    expect(r.issues.map((i) => i.rule).sort()).toEqual(["ftp-anonymous", "open-ports"]);
    // A name of invisible characters only.
    const nameless = await read("nmap", file(host("192.0.2.1", port(`<script id="x" output="">${vulnerable("NMAP-1", "\u200b".repeat(500), "VULNERABLE")}</script>`))));
    expect(nameless.issues[0]!.title).toBe("Problem without a name");
    for (const i of r.issues) for (const e of i.evidence) expect(e.text).not.toMatch(/[\u0000-\u0008\u001b\u200b\u202e]/);
  });
});

describe("testssl.sh", () => {
  it("makes one finding of lines with one solution", async () => {
    const r = await read("testssl", TESTSSL);
    expect(rules(r)).toEqual(["critical certificate-trust", "critical heartbleed", "high certificate-expiry", "high old-versions", "low hsts", "medium post-quantum", "medium weak-ciphers"]);
    expect(byRule(r, "old-versions")).toMatchObject({
      title: "Old TLS versions are accepted",
      affected: ["www.example.com:443", "mail.example.com:465"],
      evidence: [
        { caption: "www.example.com:443 (192.0.2.10)", text: "HIGH      SSLv3: offered\nLOW       TLS1: offered (deprecated)" },
        { caption: "mail.example.com:465 (192.0.2.25)", text: "LOW       TLS1: offered (deprecated)" },
      ],
    });
    const { references, evidence } = byRule(r, "weak-ciphers");
    expect(references).toEqual(["https://ssl-config.mozilla.org/", ...["2016-2183", "2016-6329", "2013-0169"].map((n) => `https://www.cve.org/CVERecord?id=CVE-${n}`)]);
    expect(evidence[0]!.text!.split("\n")).toHaveLength(4);
    // A check that didn't run isn't a result; a grade isn't a problem of its own.
    expect(r.warnings).toEqual(["www.example.com:443: some checks didn't run, so this scan says nothing about ticketbleed", "7 checks were left out: passed, or for information only."]);
    expect(r.skipped).toBe(7);
  });

  it("reads the structured file, and checks it doesn't know", async () => {
    const r = await read("testssl", PRETTY);
    expect(rules(r)).toEqual(["high robot", "low old-versions", "medium brandnewattack"]);
    expect(byRule(r, "brandnewattack")).toMatchObject({ title: "testssl.sh reports a problem with brandnewattack", cwe: "CWE-999", affected: ["www.example.com:443"] });
    expect(r.warnings).toEqual([
      "testssl.sh: No engine or GOST support via engine with your ./bin/openssl.Linux.x86_64",
      "testssl.sh: Can't connect to '198.51.100.7:443' Make sure a firewall is not between you and your scanning target!",
      "2 checks were left out: passed, or for information only.",
    ]);
  });

  it("lists what is fine when asked", async () => {
    const r = await read("testssl", TESTSSL, true);
    const list = byRule(r, "information");
    expect(list).toMatchObject({ severity: "info", affected: ["www.example.com:443", "mail.example.com:465"] });
    expect(list.evidence[0]!.text).toContain("CRITICAL  overall_grade: T");
    expect(list.evidence[0]!.text).not.toContain("BEGIN CERTIFICATE");
    expect(r.skipped).toBe(0);
  });

  it("reads what there is of a scan that was stopped", async () => {
    const stopped = { id: "scanTime", ip: "www.example.com/192.0.2.10", port: "443", severity: "WARN", finding: "Scan interrupted" };
    expect((await read("testssl", JSON.stringify([...JSON.parse(TESTSSL), stopped]))).warnings[0]).toBe("www.example.com:443: Scan interrupted");
    expect((await read("testssl", PRETTY.replace(/"scanTime" {2}: 84/, `"scanTime"  : "Scan interrupted"`))).warnings[0]).toContain("stopped before it was done");
    const r = await read("testssl", TESTSSL.slice(0, TESTSSL.indexOf("TLS1_2")));
    expect(rules(r)).toEqual(["high old-versions"]);
    expect(r.warnings[0]).toContain("stops halfway");
    await expect(read("testssl", PRETTY.slice(0, 1500))).rejects.toThrow(/isn't valid JSON/);
  });

  it("skips broken lines, and refuses other files", async () => {
    const good = { id: "heartbleed", ip: "192.0.2.1/192.0.2.1", port: "443", severity: "CRITICAL", finding: "VULNERABLE \u001b[31m\ud800" };
    const r = await read("testssl", JSON.stringify([good, null, 3, { id: "x" }, { id: "__proto__", severity: "constructor" }, { ...good, id: "constructor", severity: "LOW" }]));
    expect(rules(r)).toEqual(["critical heartbleed", "low constructor"]);
    expect(byRule(r, "heartbleed").evidence[0]).toEqual({ caption: "192.0.2.1:443", text: "CRITICAL  heartbleed: VULNERABLE [31m\ufffd" });
    expect(r).toMatchObject({ skipped: 4, warnings: ["4 lines were skipped: the id or severity couldn't be read."] });
    await expect(read("testssl", `[{"name":"something else"}]`)).rejects.toThrow(/isn't a testssl.sh file/);
    expect((await read("testssl", "[]")).warnings[0]).toContain("no results");
  });
});

describe("OpenVAS", () => {
  it("groups by test, with the places it was seen", async () => {
    const r = await read("openvas", OPENVAS);
    expect(rules(r)).toEqual(["critical 1.3.6.1.4.1.25623.1.0.146871", "high 1.3.6.1.4.1.25623.1.0.108031", "high CVE-2023-44487", "low 1.3.6.1.4.1.25623.1.0.80091"]);
    const ciphers = byRule(r, "1.3.6.1.4.1.25623.1.0.108031");
    expect(ciphers).toMatchObject({
      title: "SSL/TLS: Report Vulnerable Cipher Suites for HTTPS",
      affected: ["192.0.2.10:443/tcp (www.example.com)", "192.0.2.11:8443/tcp"],
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
      impact: "An attacker can recover parts of the traffic.",
      recommendation: expect.stringMatching(/^The configuration of this services/),
      references: ["https://www.cve.org/CVERecord?id=CVE-2016-2183", "https://www.cve.org/CVERecord?id=CVE-2016-6329", "https://sweet32.info/"],
    });
    expect(ciphers.description).toContain("- 64-bit block cipher 3DES");
    expect(ciphers.description).toContain("CERT advisories: CB-K21/1094, DFN-CERT-2021-1618");
    expect(byRule(r, "CVE-2023-44487")).toMatchObject({ affected: ["192.0.2.11"], references: ["https://www.cve.org/CVERecord?id=CVE-2023-44487"], evidence: [{ text: expect.stringContaining("Software: cpe:/a:nginx:nginx:1.18.0") }] });
  });

  it("says how sure the scanner is, and what someone changed", async () => {
    const r = await read("openvas", OPENVAS);
    expect(byRule(r, "1.3.6.1.4.1.25623.1.0.146871").evidence[0]!.text).toContain("Quality of detection: 30% (remote_banner_unreliable)\nGreenbone isn't sure about this one. Check it by hand.");
    const changed = byRule(r, "1.3.6.1.4.1.25623.1.0.80091");
    expect(changed.cvss).toBeUndefined();
    expect(changed.evidence[0]!.text).toContain("Severity: 2.6 (changed in Greenbone, was 5.0)\nCVSS: AV:N/AC:H/Au:N/C:P/I:N/A:N");
    expect(r.warnings).toEqual([
      "1 uncertain result was included (quality of detection under 70%). The evidence says which: check those by hand first.",
      "1 informational result was left out (“Log” in Greenbone).",
      "1 result was left out: marked as false positive in Greenbone.",
      "1 result was skipped: no test, name or severity could be read.",
    ]);
    expect(r.skipped).toBe(3);
  });

  it("reads the answer of GMP, and logs when asked", async () => {
    const wrapped = `<get_reports_response status="200" status_text="OK">${OPENVAS}</get_reports_response>`;
    expect((await read("openvas", wrapped)).issues).toEqual((await read("openvas", OPENVAS)).issues);
    expect(byRule(await read("openvas", wrapped, true), "1.3.6.1.4.1.25623.1.0.51662")).toMatchObject({ severity: "info", title: "Traceroute" });
    // Only the inner report, as some scripts save it.
    const inner = OPENVAS.slice(OPENVAS.indexOf("<report id", 10), OPENVAS.lastIndexOf("</report>"));
    expect((await read("openvas", inner)).issues).toHaveLength(4);
  });

  it("leaves out what a comparison of two scans no longer has", async () => {
    const result = (delta: string, oid: string) => `<result><host>192.0.2.1</host><port>80/tcp</port><nvt oid="${oid}"><name>Test ${oid}</name></nvt><threat>High</threat><severity>8.0</severity><delta>${delta}</delta></result>`;
    const r = await read("openvas", `<report><report><gmp><version>22.5</version></gmp><results>${result("gone", "1.1")}${result("new", "1.2")}</results></report></report>`);
    expect(rules(r)).toEqual(["high 1.2"]);
    expect(r.warnings).toEqual(["1 result was left out: no longer found by the newer scan."]);
  });

  it("explains a report without results", async () => {
    await expect(read("openvas", `<get_reports_response status="200"><report id="x" extension="pdf">aGVsbG8=</report></get_reports_response>`)).rejects.toThrow(/no results in this file/);
    expect((await read("openvas", `<report><report><gmp/><results start="1" max="-1"></results></report></report>`)).warnings).toEqual(["The report has no results. A filter in Greenbone may hide them."]);
  });
});

describe("Qualys", () => {
  it("makes a finding of each QID, with the hosts that have it", async () => {
    const r = await read("qualys", QUALYS.scan);
    expect(rules(r)).toEqual(["critical qualys:910002", "high qualys:910003", "medium qualys:910001"]);
    expect(byRule(r, "qualys:910001")).toMatchObject({
      title: "Server Accepts Example Birthday Ciphers",
      affected: ["192.0.2.10:443/tcp (portal.nordlys.example)", "192.0.2.11:8443/tcp"],
      cvss: "CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
      description: "The server accepts ciphers with blocks of 64 bits.\n\nIt was asked with each of them:\n- DES\n- 3DES\n\nOur proxy team knows about it.\n\nPublic exploits are known: Example Exploit Archive.",
      impact: "Someone in between can recover parts of a long session.",
      recommendation: "Turn the ciphers off.\nSee the guide.",
      references: ["https://www.cve.org/CVERecord?id=CVE-2016-2183", "https://vendor.example/advisories/birthday", "https://vendor.example/kb?id=7&lang=en"],
    });
    expect(byRule(r, "qualys:910001").evidence[0]!.text).toMatch(/^Severity: 3 of 5\nChanged in Qualys, was 2\nCVSS 3: 7\.5 .*\n\nCIPHER\tKEY-EXCHANGE\tGRADE\n/);
    expect(r).toMatchObject({ skipped: 2, warnings: ["2 results were left out: “Information gathered” in Qualys. Include informational issues to import them."] });
  });

  it("says which ones are only potential", async () => {
    for (const text of [QUALYS.scan, QUALYS.report, QUALYS.csv]) {
      const r = await read("qualys", text);
      expect(byRule(r, "qualys:910003")).toMatchObject({ confidence: "tentative", evidence: [{ text: expect.stringContaining("isn't sure about this one") }] });
      expect(byRule(r, "qualys:910001").confidence).toBeUndefined();
    }
  });

  it("gives the same rules for a scan, a report and CSV", async () => {
    const report = await read("qualys", QUALYS.report);
    expect(rules(report)).toEqual(["high qualys:910003", "medium qualys:910001"]);
    expect(report.warnings).toEqual([
      "1 result was left out: “Information gathered” in Qualys. Include informational issues to import them.",
      "1 result was left out: fixed or ignored in Qualys.",
      "1 result was left out: its QID, severity or description is missing.",
    ]);
    const csv = await read("qualys", QUALYS.csv);
    expect(rules(csv)).toEqual(rules(report));
    expect(byRule(csv, "qualys:910001")).toMatchObject({
      affected: ["192.0.2.10:443/tcp (portal.nordlys.example)", "192.0.2.11:8443/tcp"],
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
      description: expect.stringContaining('such as "3DES"'),
      references: ["https://www.cve.org/CVERecord?id=CVE-2016-2183", "https://vendor.example/kb"],
    });
    // Without its Results the file still says what and where.
    expect(rules(await read("qualys", `IP,QID,Title,Type,Severity\n192.0.2.1,1,One,Vuln,5\nIP,QID,Title,Type,Severity\n192.0.2.2,1,One,Vuln,5\n192.0.2.3,x,One,Vuln,5`))).toEqual(["critical qualys:1"]);
  });

  it("reads web applications, but not the sensitive content in them", async () => {
    const r = await read("qualys", QUALYS.was);
    expect(rules(r)).toEqual(["critical qualys:950001", "high qualys:950002"]);
    expect(byRule(r, "qualys:950001")).toMatchObject({
      affected: ["https://shop.kelpie.example/search"],
      cwe: 79,
      evidence: [{ caption: "https://shop.kelpie.example/search (q)", text: expect.stringContaining('Payload: "><x>'), request: expect.stringContaining("Cookie: session=[left out]"), response: '<h1>Søk "><x></h1>' }],
    });
    expect(byRule(r, "qualys:950002").evidence).toEqual([{ caption: "https://shop.kelpie.example/export", text: expect.stringContaining("wasn't imported") }]);
    expect(r.warnings).toContain("2 results were left out: fixed or ignored in Qualys.");
    expect(byRule(await read("qualys", QUALYS.was, true), "qualys:950003").evidence[0]!.text).toBe("Links: 3");
    // The same in a report on applications.
    const other = QUALYS.was.replaceAll("WAS_SCAN_REPORT", "WAS_WEBAPP_REPORT").replace("<RESULTS>", "<RESULTS><WEB_APPLICATION><URL>https://shop.kelpie.example/</URL>").replace("</RESULTS>", "</WEB_APPLICATION></RESULTS>");
    expect(rules(await read("qualys", other))).toEqual(rules(r));
  });

  it("explains files without results", async () => {
    await expect(read("qualys", `<HOST_LIST_VM_DETECTION_OUTPUT><RESPONSE/></HOST_LIST_VM_DETECTION_OUTPUT>`)).rejects.toThrow(/only numbers/);
    await expect(read("qualys", `<SCAN value="x"><ERROR number="1">No such scan</ERROR></SCAN>`)).rejects.toThrow(/No such scan/);
    await expect(read("qualys", "a,b\n1,2")).rejects.toThrow(/no list of results/);
    expect((await read("qualys", `<SCAN value="x"><HEADER><KEY value="STATUS">CANCELED</KEY></HEADER></SCAN>`)).warnings).toEqual(["The status of the scan is canceled, so it isn't complete.", "There are no results in this file."]);
  });
});

describe("InsightVM", () => {
  it("puts the hosts of a vulnerability together", async () => {
    const r = await read("nexpose", NEXPOSE);
    expect(rules(r)).toEqual(["high nexpose:examplehttpd-cve-2026-10001", "low nexpose:generic-tcp-timestamp", "medium nexpose:tls-example-timing"]);
    expect(byRule(r, "nexpose:examplehttpd-cve-2026-10001")).toMatchObject({
      title: "Examplehttpd: Path traversal (CVE-2026-10001)",
      affected: ["192.0.2.20:443/tcp (files.fjord.example)", "192.0.2.21:8443/tcp"],
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
      references: ["https://www.cve.org/CVERecord?id=CVE-2026-10001", "https://vendor.example/advisories/10001"],
    });
    expect(r).toMatchObject({ skipped: 1, warnings: ["1 result was left out: there is an exception for it in InsightVM."] });
  });

  it("keeps the order of paragraphs, lists, links and commands", async () => {
    const { description, recommendation, evidence } = byRule(await read("nexpose", NEXPOSE), "nexpose:examplehttpd-cve-2026-10001");
    expect(description).toBe("A flaw in how paths are cleaned lets a reader leave the folder > of the site.\n\nAffected are:\n- 1.0\n- 1.2\n\nPublic exploits are known: Examplehttpd path traversal.\n\nAdvisories: DSA-0001");
    expect(recommendation).toBe("Upgrade to 1.3\n\nDownload it from: the vendor (https://vendor.example/download?a=1&b=<2>)\n- Stop the service.\n- Run:\napt-get update\napt-get install examplehttpd");
    expect(evidence[0]!.text).toContain("It compared versions and didn't use the weakness.\nSeverity: 8 of 10");
    expect(evidence[1]!.text).toContain("used the weakness to prove it");
  });

  it("says which ones are only potential, and explains the older format", async () => {
    expect(byRule(await read("nexpose", NEXPOSE), "nexpose:tls-example-timing")).toMatchObject({ confidence: "tentative", evidence: [{ text: expect.stringContaining("isn't sure") }] });
    await expect(read("nexpose", NEXPOSE.replace(/<VulnerabilityDefinitions>[\s\S]*<\/VulnerabilityDefinitions>/, ""))).rejects.toThrow(/XML Export 2\.0/);
  });
});

describe("Acunetix", () => {
  it("groups by the name of the problem", async () => {
    const r = await read("acunetix", ACUNETIX);
    expect(rules(r)).toEqual(["high acunetix:sql injection", "medium acunetix:vulnerable javascript library"]);
    expect(byRule(r, "acunetix:sql injection")).toMatchObject({
      affected: ["https://shop.kelpie.example/product.php", "https://shop.kelpie.example/cart.php"],
      cwe: 89,
      cvss: "CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:N",
      impact: "An attacker can read and change the database.",
      recommendation: 'Use parameters. Never build a query from text such as "<id>".',
      references: ["https://owasp.org/www-community/attacks/SQL_Injection"],
    });
    expect(byRule(r, "acunetix:vulnerable javascript library")).toMatchObject({ affected: ["https://shop.kelpie.example"], cwe: 1395, references: ["https://www.cve.org/CVERecord?id=CVE-2026-10002"], description: expect.stringContaining("Remove the <script> that") });
    expect(r).toMatchObject({ skipped: 2, warnings: ["1 informational result was left out: include informational issues to import them.", "1 result was left out: marked as false positive in Acunetix."] });
  });

  it("keeps the request, without what the scanner was signed in with", async () => {
    const [first] = byRule(await read("acunetix", ACUNETIX), "acunetix:sql injection").evidence;
    expect(first).toMatchObject({ caption: "https://shop.kelpie.example/product.php (id)", text: expect.stringContaining("Error message found:\nSyntax error\n  near") });
    expect(first!.request).toBe("GET /product.php?id=1'%22 HTTP/1.1\nHost: shop.kelpie.example\nCookie: PHPSESSID=[left out]; theme=[left out]\nAuthorization: Basic [left out]");
    expect(first!.response).toContain("Set-Cookie: PHPSESSID=[left out]; path=/; HttpOnly");
  });
});

describe("Invicti", () => {
  it("reads the files of Netsparker and Invicti Standard", async () => {
    const r = await read("invicti", NETSPARKER);
    expect(rules(r)).toEqual(["high invicti:xss", "medium invicti:outofdateexampleframework"]);
    expect(byRule(r, "invicti:xss")).toMatchObject({
      title: "Cross-site Scripting",
      affected: ["https://pay.mossgate.example/login"],
      cwe: 79,
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N",
      impact: "An attacker can:\n- Act as the user.\n- Change the page.",
      references: ["https://owasp.org/www-community/attacks/xss/", "https://cheatsheetseries.owasp.org/"],
      evidence: [{ text: "Confirmed by Invicti.\nParameter: next (Querystring)\nIdentified Field Name: next", request: expect.stringContaining("username=ada&password=[left out]") }],
    });
    expect(byRule(r, "invicti:outofdateexampleframework")).toMatchObject({ confidence: "tentative", references: ["https://www.cve.org/CVERecord?id=CVE-2026-10003"], evidence: [{ text: "Not confirmed by Invicti (90% sure). Check it by hand." }] });
    expect(r.warnings).toEqual(["1 result was left out: “Best practice” and “Information” in Invicti. Include informational issues to import them."]);
    expect(rules(await read("invicti", NETSPARKER.replaceAll("netsparker", "invicti")))).toEqual(rules(r));
  });

  it("reads Invicti Enterprise, with the same rules", async () => {
    const r = await read("invicti", INVICTI);
    expect(rules(r)).toEqual(["high invicti:xss"]);
    expect(r.issues[0]).toMatchObject({ affected: ["https://pay.mossgate.example/login", "https://pay.mossgate.example/c"], cwe: 79, recommendation: "See the remedy.\n\nEncode output.", evidence: [{ request: expect.stringContaining("GET /login"), response: '<a href=""onload">' }, {}] });
    expect(r.warnings).toEqual(["2 results were left out: fixed, accepted, ignored or a false positive in Invicti."]);
  });
});

describe("Nikto", () => {
  it("puts what is solved together in one finding", async () => {
    const r = await read("nikto", NIKTO.json);
    expect(rules(r)).toEqual(["low nikto:cookie-flags", "low nikto:directory-listing", "low nikto:interesting", "low nikto:security-headers"]);
    expect(byRule(r, "nikto:security-headers")).toMatchObject({ affected: ["www.brinefox.example:443/", "api.brinefox.example:8443/"], evidence: [{ text: "GET /: Suggested security header missing: content-security-policy." }, {}, {}] });
    expect(byRule(r, "nikto:interesting").affected).toEqual(["www.brinefox.example:443/backup/", "www.brinefox.example:443/test/"]);
    expect(r).toMatchObject({ skipped: 1, warnings: ["1 result was left out: for information only. Include informational issues to import them."] });
    expect(byRule(await read("nikto", NIKTO.json, true), "nikto:information").severity).toBe("info");
  });

  it("reads XML, and never takes the password along", async () => {
    const r = await read("nikto", NIKTO.xml);
    expect(rules(r)).toEqual(["high nikto:default-account", "low nikto:000812", "low nikto:outdated:examplehttpd", "low nikto:security-headers"]);
    expect(byRule(r, "nikto:default-account").evidence[0]!.text).toBe("GET /manage/: Default account found for 'Example Manager' at (ID 'admin', PW [left out]). Example appliance.");
    expect(byRule(r, "nikto:000812")).toMatchObject({ title: "Example info script shows settings of the server", affected: ["www.brinefox.example:443/old/info.php"], references: ["https://www.cve.org/CVERecord?id=CVE-2026-10004", "https://vendor.example/info"] });
  });

  it("reads the broken JSON of version 2.5 with two servers", async () => {
    const r = await read("nikto", NIKTO.old);
    expect(byRule(r, "nikto:security-headers").affected).toEqual(["www.brinefox.example:443/", "api.brinefox.example:8443/"]);
    expect(r.warnings).toEqual([]);
    const half = await read("nikto", `${NIKTO.old}{"host":"x","vulnerabilities":[`);
    expect(half).toMatchObject({ issues: r.issues, warnings: [expect.stringContaining("stops halfway")] });
    await expect(read("nikto", "[]")).rejects.toThrow(/no results of Nikto/);
  });
});

describe("Prowler", () => {
  it("groups the resources of a check, and leaves out what passed", async () => {
    const r = await read("prowler", PROWLER.json);
    expect(rules(r)).toEqual(["critical prowler:s3_bucket_example_public_access", "medium prowler:iam_example_password_policy"]);
    expect(byRule(r, "prowler:s3_bucket_example_public_access")).toMatchObject({
      title: "Check failed: S3 bucket is not public",
      affected: ["arn:aws:s3:::nordlys-backup", "arn:aws:s3:::nordlys-web"],
      description: expect.stringMatching(/^Buckets are checked for public access\./),
      impact: "Anyone on the internet can read the files.",
      recommendation: "Turn on Block Public Access for the account.",
      references: ["https://docs.cloud.example/fix", "https://docs.cloud.example/related", "https://docs.cloud.example/more"],
      evidence: [{ caption: "2 resources", text: "arn:aws:s3:::nordlys-backup: S3 Bucket nordlys-backup is public.\narn:aws:s3:::nordlys-web: S3 Bucket nordlys-web is public." }],
    });
    expect(byRule(r, "prowler:iam_example_password_policy").affected).toEqual(["password_policy, us-east-1, account 123456789012"]);
    expect(r).toMatchObject({
      skipped: 3,
      warnings: ["1 result was left out: muted in Prowler.", "1 informational result was left out: include informational issues to import them.", "1 check was left out: Prowler can't do them, so somebody has to do them by hand."],
    });
  });

  it("gives the same for CSV, and for a ZIP with both", async () => {
    const json = await read("prowler", PROWLER.json);
    expect(await read("prowler", PROWLER.csv)).toEqual(json);
    expect(await read("prowler", { "output/scan.ocsf.json": PROWLER.json, "output/scan.csv": PROWLER.csv })).toEqual(json);
    // Version 3 has other names for the resource.
    expect(await read("prowler", PROWLER.csv.replace("RESOURCE_UID;RESOURCE_NAME", "RESOURCE_ARN;RESOURCE_ID"))).toEqual(json);
  });

  it("reads what there is of a scan that was stopped, and refuses other files", async () => {
    const r = await read("prowler", PROWLER.json.slice(0, 7000));
    expect(rules(r)).toEqual(["critical prowler:s3_bucket_example_public_access"]);
    expect(r.warnings[0]).toContain("stops halfway");
    await expect(read("prowler", "PROVIDER;DESCRIPTION;REQUIREMENTS_ID\naws;x;1")).rejects.toThrow(/compliance folder/);
    await expect(read("prowler", `[{"a":1}]`)).rejects.toThrow(/no results of Prowler/);
  });
});

describe("ScoutSuite", () => {
  it("names the resources that a rule flagged", async () => {
    const r = await read("scoutsuite", SCOUTSUITE);
    expect(rules(r)).toEqual(["high scoutsuite:aws:ec2-instance-with-example-secret", "high scoutsuite:aws:ec2-security-group-opens-example-port", "high scoutsuite:aws:iam-password-policy-example-length", "medium scoutsuite:aws:iam-user-example-keys"]);
    const ports = byRule(r, "scoutsuite:aws:ec2-security-group-opens-example-port");
    expect(ports).toMatchObject({
      title: "Security Group Opens Example Port to All",
      affected: ["arn:aws:ec2:eu-north-1:123456789012:security-group/sg-1", "build (sg-2), eu-north-1, account 123456789012", expect.stringMatching(/^ec2\.regions\.eu-west-1\.vpcs\.vpc-9\.security_groups\.sg-1\./)],
      description: expect.stringMatching(/^The port is open to the internet\.\n\nSee the guide\./),
      references: ["https://docs.cloud.example/ports", "https://docs.cloud.example/groups"],
      evidence: [{ caption: "3 resources", text: expect.stringContaining("security-group/sg-1: rules.ingress.protocols.TCP.ports.22.cidrs.0.CIDR\n") }],
    });
    // A name with dots in it, and a rule about the whole service.
    expect(byRule(r, "scoutsuite:aws:iam-user-example-keys").affected).toEqual(["arn:aws:iam::123456789012:user/anna.berg@nordlys.example"]);
    expect(byRule(r, "scoutsuite:aws:iam-password-policy-example-length").affected).toEqual(["iam, account 123456789012"]);
  });

  it("finds the results in a ZIP with the rest of the report", async () => {
    const r = await read("scoutsuite", { "scoutsuite-results/scoutsuite_exceptions_x.js": "exceptions =\n{}", "scoutsuite-results/scoutsuite_results_x.js": SCOUTSUITE, "inc/helpers.js": "function a() { return {}; }" });
    expect(r).toEqual(await read("scoutsuite", SCOUTSUITE));
    await expect(read("scoutsuite", "exceptions =\n{}")).rejects.toThrow(/no results of ScoutSuite/);
    await expect(read("scoutsuite", SCOUTSUITE.slice(0, 3000))).rejects.toThrow(/stopped halfway/);
  });
});

describe("PingCastle", () => {
  it("makes a finding of each rule, by its points", async () => {
    const r = await read("pingcastle", PINGCASTLE);
    expect(rules(r)).toEqual(["high pingcastle:A-Krbtgt", "low pingcastle:S-NoPreAuth", "medium pingcastle:A-PwdGPO", "medium pingcastle:P-BrandNewRule"]);
    expect(byRule(r, "pingcastle:S-NoPreAuth")).toMatchObject({
      title: "Accounts can be attacked without signing in (AS-REP roasting)",
      affected: ["corp.fjord.example"],
      cwe: 522,
      evidence: [{ text: "S-NoPreAuth: Number of accounts which do not require kerberos pre-authentication: 2\nPoints: 5 (stale objects)\n\nName: svc_backup Created: 2016-01-01\nName: svc_<print>" }],
    });
    expect(byRule(r, "pingcastle:A-Krbtgt").evidence[0]!.text).toContain("Last change of the Kerberos password: 1460 day(s) ago");
    // One that came after this plugin.
    expect(byRule(r, "pingcastle:P-BrandNewRule")).toMatchObject({ title: "Something new was found: 3", recommendation: expect.stringContaining("Look up P-BrandNewRule") });
    expect(r).toMatchObject({ skipped: 1, warnings: ["1 rule was left out: 0 points, for information only. Include informational issues to import them."] });
  });

  it("says where passwords are, and not which", async () => {
    const { evidence } = byRule(await read("pingcastle", PINGCASTLE), "pingcastle:A-PwdGPO");
    expect(evidence).toEqual([{ caption: "corp.fjord.example", text: expect.stringMatching(/They weren't imported\.\n\nPolicy: Local administrator, user: localadmin$/) }]);
  });

  it("explains a report without rules, or one that is encrypted", async () => {
    await expect(read("pingcastle", PINGCASTLE.replace(/<RiskRules>[\s\S]*<\/RiskRules>/, ""))).rejects.toThrow(/--level Full/);
    await expect(read("pingcastle", "<EncryptedData/>")).rejects.toThrow(/decrypted/);
    expect((await read("pingcastle", PINGCASTLE.replace(/<RiskRules>[\s\S]*<\/RiskRules>/, "<RiskRules/>"))).issues).toEqual([]);
  });
});

describe("every format", () => {
  const files = [
    ["nmap", NMAP], ["testssl", TESTSSL], ["testssl", PRETTY], ["openvas", OPENVAS],
    ["qualys", QUALYS.scan], ["qualys", QUALYS.report], ["qualys", QUALYS.csv], ["qualys", QUALYS.was],
    ["nexpose", NEXPOSE], ["acunetix", ACUNETIX], ["invicti", NETSPARKER], ["invicti", INVICTI],
    ["nikto", NIKTO.xml], ["nikto", NIKTO.json], ["nikto", NIKTO.old],
    ["prowler", PROWLER.json], ["prowler", PROWLER.csv], ["scoutsuite", SCOUTSUITE], ["pingcastle", PINGCASTLE],
  ] as const;

  it("never takes passwords, keys and sessions along", async () => {
    // Every secret in the example files, as a scanner leaves them there.
    const secrets = /Demo-\d|AKIAIOSFODNN7EXAMPLE|0123456789abcdef|fedcba9876543210|YWRhOmh1bnRlcjI|ab12cd34|4111111|nordl_ab/;
    for (const [id, text] of files) expect(JSON.stringify(await read(id, text, true)), id).not.toMatch(secrets);
  });

  it("has rules that say which scanner they are from, for the newer formats", async () => {
    for (const [id, text] of files.slice(4)) for (const { rule, title, affected } of (await read(id, text)).issues) {
      expect(rule.startsWith(`${id}:`)).toBe(true);
      expect(title).toBeTruthy();
      expect(affected.length).toBeGreaterThan(0);
    }
  });

  it("refuses the files of the others", async () => {
    // Some two hundred runs of the plugin, so a few at a time, and long enough for a busy computer.
    for (const { id } of plugin.manifest.importers) await Promise.all(files.filter(([other]) => other !== id).map(([other, text]) => expect(read(id, text), `${other} as ${id}`).rejects.toThrow(/./)));
  }, 120_000);

  it("keeps two files apart that are read at the same time", async () => {
    const [prowler, other] = await Promise.allSettled([read("prowler", { "a.ocsf.json": PROWLER.json }), read("prowler", { "a.ocsf.json": "[]" })]);
    expect([prowler.status, other.status]).toEqual(["fulfilled", "rejected"]);
  });

  it("survives files with the wrong things in them", async () => {
    for (const [id, text] of files.slice(4)) {
      // Every element or value empty, and names that JavaScript has of its own.
      const empty = text.startsWith("<") ? text.replace(/>[^<>]+</g, "><").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "") : text.replace(/: ?"[^"\n]*"/g, ': "constructor"');
      const r = await read(id, empty).catch((e: Error) => e.message);
      if (typeof r === "string") expect(r).not.toMatch(/undefined|not a function|Cannot read/);
    }
  });

  it("gives the same rules for the same scan, and for a later one", async () => {
    const places = (r: ImportResultOutput) => r.issues.map((i) => [i.rule, i.group, i.affected]);
    for (const [id, text] of files) {
      const first = await read(id, text);
      expect(await read(id, text)).toEqual(first);
      const later = text.replaceAll(/17724\d{5}/g, "1775000000").replaceAll("2026-03-02", "2026-04-02").replaceAll(/7\.95|22\.5</g, (v) => (v === "7.95" ? "7.98" : "23.0<"));
      expect(places(await read(id, later))).toEqual(places(first));
    }
  });

  it("refuses files that are cut off or of another kind, with words that help", async () => {
    await expect(read("nmap", NMAP.slice(0, 5000))).rejects.toThrow(/isn't valid XML.*stopped halfway/);
    await expect(read("openvas", OPENVAS.slice(0, 5000))).rejects.toThrow(/isn't valid XML/);
    await expect(read("nmap", OPENVAS)).rejects.toThrow(/isn't an Nmap file/);
    await expect(read("openvas", NMAP)).rejects.toThrow(/no results in this file/);
    await expect(read("testssl", NMAP)).rejects.toThrow(/isn't valid JSON/);
    await expect(read("nmap", "hello")).rejects.toThrow(/isn't XML/);
    await expect(read("nmap", `<!DOCTYPE nmaprun [<!ENTITY a "b">]><nmaprun/>`)).rejects.toThrow(/entities/);
  });
});
