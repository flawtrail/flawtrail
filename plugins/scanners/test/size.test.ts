import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";

// The largest file Flawtrail takes is 25 MB, and code gets 60 seconds and 768 MB
// for it. These files are that large, and shaped like real ones. The ø makes
// JavaScript use two bytes for every character, as one odd banner does.

let plugin: Awaited<ReturnType<typeof testPlugin>>;
beforeAll(async () => {
  plugin = await testPlugin(fileURLToPath(new URL("..", import.meta.url)));
});
afterAll(closeSandboxes);

const SIZE = 25_000_000;
function fill(entry: (i: number) => string, between = "\n"): string {
  const out: string[] = [];
  for (let i = 0, size = 0; size < SIZE; i++) {
    out.push(entry(i));
    size += out[i]!.length + between.length;
  }
  return out.join(between);
}
const address = (i: number) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
async function timed(importer: string, text: string, informational = true) {
  const start = performance.now();
  const r = await plugin.import(importer, "scan", text, informational);
  const seconds = (performance.now() - start) / 1000;
  console.info(`${importer}: ${(text.length / 1e6).toFixed(1)} MB in ${seconds.toFixed(1)} s, ${r.issues.length} issues`);
  expect(seconds).toBeLessThan(40);
  return r;
}

it("reads a large Nmap file", { timeout: 60_000 }, async () => {
  const host = (i: number) => `<host starttime="1772438401" endtime="1772438460"><status state="up" reason="syn-ack" reason_ttl="63"/>
<address addr="${address(i)}" addrtype="ipv4"/>
<hostnames><hostname name="host-${i}.example.com" type="PTR"/></hostnames>
<ports><extraports state="closed" count="995"><extrareasons reason="reset" count="995" proto="tcp" ports="1-20"/></extraports>
<port protocol="tcp" portid="22"><state state="open" reason="syn-ack" reason_ttl="63"/><service name="ssh" product="OpenSSH" version="8.9p1" extrainfo="Ubuntu Linux; protocol 2.0" method="probed" conf="10"><cpe>cpe:/a:openbsd:openssh:8.9p1</cpe></service></port>
<port protocol="tcp" portid="443"><state state="open" reason="syn-ack" reason_ttl="63"/><service name="http" product="nginx" tunnel="ssl" method="probed" conf="10"/><script id="http-title" output="Velkommen til Nordlys Energi ø"/><script id="ssl-enum-ciphers" output="&#xa;  TLSv1.0: &#xa;    ciphers: &#xa;      TLS_RSA_WITH_3DES_EDE_CBC_SHA (rsa 2048) - C&#xa;  least strength: C"><table key="TLSv1.0"><table key="ciphers"><table><elem key="name">TLS_RSA_WITH_3DES_EDE_CBC_SHA</elem><elem key="strength">C</elem></table></table></table><elem key="least strength">C</elem></script></port>
<port protocol="tcp" portid="445"><state state="open" reason="syn-ack" reason_ttl="63"/><service name="microsoft-ds" method="table" conf="3"/></port>
</ports></host>`;
  const r = await timed("nmap", `<?xml version="1.0"?><nmaprun scanner="nmap" start="1772438400">${fill(host)}</nmaprun>`);
  expect(r.issues.map((i) => i.rule).sort()).toEqual(["exposed-files", "open-ports", "tls-old", "tls-weak"]);
  const list = r.issues.find((i) => i.rule === "open-ports")!;
  expect(list.affected).toHaveLength(5000);
  expect(list.evidence).toHaveLength(10);
  expect(list.evidence[9]!.text).toMatch(/… \d+ more were left out\.$/);
});

it("reads a large testssl.sh file", { timeout: 60_000 }, async () => {
  const ids = ["SSLv3", "TLS1", "TLS1_2", "cipher-tls1_x0a", "cert_notAfter <hostCert#1>", "HSTS", "LUCKY13", "heartbleed", "banner_server", "engine_problem"];
  const levels = ["HIGH", "LOW", "OK", "MEDIUM", "INFO", "LOW", "LOW", "CRITICAL", "INFO", "WARN"];
  const row = (i: number) => `         {
              "id"           : "${ids[i % 10]}",
              "ip"           : "host-${Math.floor(i / 100)}.example.com/${address(Math.floor(i / 100))}",
              "port"         : "443",
              "severity"     : "${levels[i % 10]}",
              "finding"      : "offered ø"
          }`;
  const r = await timed("testssl", `[\n${fill(row, "\n,")}\n]`);
  expect(r.issues.map((i) => i.rule).sort()).toEqual(["heartbleed", "hsts", "information", "old-versions", "weak-ciphers"]);
});

it("reads a large OpenVAS report", { timeout: 60_000 }, async () => {
  const result = (i: number) => `<result id="11111111-1111-4111-8111-${String(i).padStart(12, "0")}"><name>Test ${i % 700}</name><host>${address(i % 5000)}<asset asset_id=""/><hostname>host-${i % 5000}.example.com</hostname></host><port>443/tcp</port><nvt oid="1.3.6.1.4.1.25623.1.0.${i % 700}"><type>nvt</type><name>Test ${i % 700}</name><family>General</family><cvss_base>7.5</cvss_base><severities score="7.5"><severity type="cvss_base_v3"><origin>NVD</origin><score>7.5</score><value>CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N</value></severity></severities><tags>summary=${"A service is prone to a problem. ".repeat(10)}|insight=${"It happens when something is wrong. ".repeat(10)}|impact=Someone can read it.</tags><solution type="VendorFix">Update.</solution><refs><ref type="cve" id="CVE-2024-${10000 + (i % 700)}"/><ref type="url" id="https://example.com/${i % 700}"/></refs></nvt><threat>High</threat><severity>7.5</severity><qod><value>80</value><type>remote_banner</type></qod><description>Installed version: 1.${i} ø
Fixed version: 2.0</description></result>`;
  const r = await timed("openvas", `<report id="x"><report id="x"><gmp><version>22.5</version></gmp><results start="1" max="-1">${fill(result)}</results></report></report>`);
  expect(r.issues).toHaveLength(700);
});
