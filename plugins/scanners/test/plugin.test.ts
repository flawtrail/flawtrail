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

let plugin: Awaited<ReturnType<typeof testPlugin>>;
beforeAll(async () => {
  plugin = await testPlugin(fileURLToPath(new URL("..", import.meta.url)));
});
afterAll(closeSandboxes);

const read = (importer: string, text: string, informational = false) => plugin.import(importer, "scan", text, informational);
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

describe("every format", () => {
  const files = [["nmap", NMAP], ["testssl", TESTSSL], ["testssl", PRETTY], ["openvas", OPENVAS]] as const;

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
