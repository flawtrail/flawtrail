import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";

// The largest file Flawtrail takes is 25 MB, and code gets 60 seconds and 768 MB
// for it, and is stopped after that. These files are that large, and shaped like real ones. The ø makes
// JavaScript use two bytes for every character, as one odd banner does. In a ZIP
// a file can be 150 MB.

let plugin: Awaited<ReturnType<typeof testPlugin>>;
beforeAll(async () => {
  plugin = await testPlugin(fileURLToPath(new URL("..", import.meta.url)));
});
afterAll(closeSandboxes);

const SIZE = 25_000_000;
function fill(entry: (i: number) => string, between = "\n", most = SIZE): string {
  const out: string[] = [];
  for (let i = 0, size = 0; size < most; i++) {
    out.push(entry(i));
    size += out[i]!.length + between.length;
  }
  return out.join(between);
}
const address = (i: number) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
const prose = (n: number) => "Something is wrong here, and this says what. ".repeat(n);
async function timed(importer: string, text: string, informational = true, format: string | null = null) {
  const start = performance.now();
  const r = await plugin.import(importer, importer === "prowler" || importer === "scoutsuite" ? "scan.json" : "scan", text, informational, format);
  const seconds = (performance.now() - start) / 1000;
  console.info(`${importer}: ${(text.length / 1e6).toFixed(1)} MB in ${seconds.toFixed(1)} s, ${r.issues.length} issues`);
  return r;
}

it("reads a large Nmap file", { timeout: 100_000 }, async () => {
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

it("reads a large testssl.sh file", { timeout: 100_000 }, async () => {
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

it("reads a large OpenVAS report", { timeout: 100_000 }, async () => {
  const result = (i: number) => `<result id="11111111-1111-4111-8111-${String(i).padStart(12, "0")}"><name>Test ${i % 700}</name><host>${address(i % 5000)}<asset asset_id=""/><hostname>host-${i % 5000}.example.com</hostname></host><port>443/tcp</port><nvt oid="1.3.6.1.4.1.25623.1.0.${i % 700}"><type>nvt</type><name>Test ${i % 700}</name><family>General</family><cvss_base>7.5</cvss_base><severities score="7.5"><severity type="cvss_base_v3"><origin>NVD</origin><score>7.5</score><value>CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N</value></severity></severities><tags>summary=${"A service is prone to a problem. ".repeat(10)}|insight=${"It happens when something is wrong. ".repeat(10)}|impact=Someone can read it.</tags><solution type="VendorFix">Update.</solution><refs><ref type="cve" id="CVE-2024-${10000 + (i % 700)}"/><ref type="url" id="https://example.com/${i % 700}"/></refs></nvt><threat>High</threat><severity>7.5</severity><qod><value>80</value><type>remote_banner</type></qod><description>Installed version: 1.${i} ø
Fixed version: 2.0</description></result>`;
  const r = await timed("openvas", `<report id="x"><report id="x"><gmp><version>22.5</version></gmp><results start="1" max="-1">${fill(result)}</results></report></report>`);
  expect(r.issues).toHaveLength(700);
});

it("reads large Qualys files", { timeout: 200_000 }, async () => {
  const vuln = (n: number) => `<VULN number="${n}" cveid="CVE-2024-${10000 + n}" severity="${(n % 5) + 1}"><TITLE><![CDATA[Example problem ${n} ø]]></TITLE><CVSS3_BASE>7.5 (AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N)</CVSS3_BASE><DIAGNOSIS><![CDATA[${prose(8)}<P>]]></DIAGNOSIS><SOLUTION><![CDATA[${prose(4)}<A HREF="https://vendor.example/${n}">${n}</A>]]></SOLUTION><RESULT format="table"><![CDATA[Name	Password\nada	x]]></RESULT></VULN>`;
  const host = (i: number) => `<IP value="${address(i)}" name="host-${i}.example" status="up"><VULNS><CAT value="Web" port="443" protocol="tcp">${Array.from({ length: 12 }, (_, n) => vuln(1000 + ((i * 7 + n) % 700))).join("")}</CAT></VULNS></IP>`;
  expect((await timed("qualys", `<SCAN value="x">${fill(host)}</SCAN>`)).issues).toHaveLength(700);

  const row = (i: number) => `"${address(i)}","host-${i}.example","","","host scanned","${1000 + (i % 700)}","Example problem ${i % 700}","Vuln","4","443","tcp","","","CVE-2024-${10000 + (i % 700)}","7.5 (AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N)","${prose(8)}","${prose(2)}","${prose(4)}<P>
<A HREF=""https://vendor.example/"">x</A>","${prose(3)} ø"`;
  const head = `"IP","DNS","NetBIOS","OS","IP Status","QID","Title","Type","Severity","Port","Protocol","FQDN","SSL","CVE ID","CVSS3 Base","Threat","Impact","Solution","Results"`;
  expect((await timed("qualys", `"Scan Results"\n\n${head}\n${fill(row)}`)).issues).toHaveLength(700);

  const web = (i: number) => `<VULNERABILITY><ID>${i}</ID><QID>${150000 + (i % 40)}</QID><URL><![CDATA[https://shop.example/p/${i}?a=1]]></URL><PARAM>a</PARAM><STATUS>NEW</STATUS><PAYLOADS><PAYLOAD><NUM>1</NUM><PAYLOAD>x</PAYLOAD><REQUEST><METHOD>GET</METHOD><URL>https://shop.example/p/${i}?a=x</URL></REQUEST><RESPONSE><CONTENTS base64="true">${"PHA+U8O4azwvcD4K".repeat(3000)}</CONTENTS></RESPONSE></PAYLOAD></PAYLOADS></VULNERABILITY>`;
  const details = Array.from({ length: 40 }, (_, i) => `<QID><QID>${150000 + i}</QID><SEVERITY>4</SEVERITY><TITLE>Web problem ${i}</TITLE></QID>`).join("");
  expect((await timed("qualys", `<WAS_SCAN_REPORT><RESULTS><VULNERABILITY_LIST>${fill(web)}</VULNERABILITY_LIST></RESULTS><GLOSSARY><QID_LIST>${details}</QID_LIST></GLOSSARY></WAS_SCAN_REPORT>`)).issues).toHaveLength(40);
});

it("reads a large InsightVM report", { timeout: 100_000 }, async () => {
  const test = (n: number) => `<test id="example-${n}" key="" status="vulnerable-version" scan-id="1" vulnerable-since="20260101T000000000" pci-compliance-status="fail"><Paragraph><UnorderedList><ListItem>Running ø</ListItem><ListItem>Product x exists -- <URLLink LinkURL="https://a.example/${n}" LinkTitle="x"/></ListItem></UnorderedList></Paragraph></test>`;
  const node = (i: number) => `<node address="${address(i)}" status="alive"><names><name>host-${i}.example</name></names><endpoints><endpoint protocol="tcp" port="443" status="open"><services><service name="HTTPS"><tests>${Array.from({ length: 15 }, (_, n) => test((i * 7 + n) % 700)).join("\n")}</tests></service></services></endpoint></endpoints></node>`;
  const definitions = Array.from({ length: 700 }, (_, n) => `<vulnerability id="example-${n}" title="Example ${n}" severity="7" cvssScore="6.8"><description><ContainerBlockElement><Paragraph>${prose(10)}</Paragraph></ContainerBlockElement></description><solution><ContainerBlockElement><Paragraph preformat="true">update</Paragraph></ContainerBlockElement></solution></vulnerability>`).join("");
  expect((await timed("nexpose", `<NexposeReport version="2.0"><nodes>${fill(node)}</nodes><VulnerabilityDefinitions>${definitions}</VulnerabilityDefinitions></NexposeReport>`)).issues).toHaveLength(700);
});

it("reads large files of web scanners", { timeout: 300_000 }, async () => {
  const body = `GET /p HTTP/1.1\nCookie: a=b\n\n${"<p>Søk</p> password=x ".repeat(400)}`;
  const item = (i: number) => `<ReportItem id="${i}"><Name><![CDATA[Problem ${i % 60}]]></Name><Details><![CDATA[${prose(5)}<br/>]]></Details><Affects><![CDATA[/p/${i}]]></Affects><Parameter>a</Parameter><IsFalsePositive>False</IsFalsePositive><Severity>high</Severity><Description><![CDATA[<p>${prose(5)}</p>]]></Description><TechnicalDetails><Request><![CDATA[${body}]]></Request><Response><![CDATA[${body}]]></Response></TechnicalDetails></ReportItem>`;
  expect((await timed("acunetix", `<ScanGroup><Scan><StartURL>https://a.example</StartURL><ReportItems>${fill(item)}</ReportItems></Scan></ScanGroup>`)).issues).toHaveLength(60);
  const found = (i: number) => `<vulnerability confirmed="True"><url>https://a.example/${i}</url><type>Type${i % 60}</type><severity>High</severity><rawrequest><![CDATA[${body}]]></rawrequest><rawresponse><![CDATA[${body}]]></rawresponse><title>Problem</title><description><![CDATA[<p>${prose(5)}</p>]]></description></vulnerability>`;
  expect((await timed("invicti", `<netsparker>${fill(found)}</netsparker>`)).issues).toHaveLength(60);
  const line = (i: number) => `{"id": "${100000 + (i % 3000)}","references": "","method":"GET","url":"/p/${i}/","msg":"/p/${i}/: Example ${i % 3000} shows something ø."}`;
  expect((await timed("nikto", `{"host":"a.example","ip":"192.0.2.1","port":"443","banner":"","vulnerabilities":[${fill(line, ",")}]}`)).issues).toHaveLength(3000);
});

it("reads a whole cloud account", { timeout: 300_000 }, async () => {
  const result = (i: number) => JSON.stringify({ message: "x", metadata: { event_code: `check_${i % 500}`, product: { name: "Prowler", vendor_name: "Prowler" } }, severity: "High", status: "New", status_code: i % 3 ? "PASS" : "FAIL", status_detail: `Resource ${i} is open ø.`, unmapped: { compliance: { a: [prose(5)] } }, finding_info: { title: `Check ${i % 500}`, desc: prose(5) }, resources: [{ uid: `arn:aws:s3:::bucket-${i}`, name: `bucket-${i}`, region: "eu-north-1", data: { metadata: { policy: prose(20) } } }], cloud: { account: { uid: "123456789012" } }, remediation: { desc: prose(3), references: [] }, risk_details: prose(3) }, null, 4);
  const r = await timed("prowler", `[${fill(result, ",", 140_000_000)}]`);
  expect(r.issues).toHaveLength(500);

  const instances = Object.fromEntries(Array.from({ length: 40_000 }, (_, i) => [`i-${i}`, { id: `i-${i}`, name: `host ${i} ø`, user_data: prose(50) }]));
  const items = (n: number) => Array.from({ length: 5000 }, (_, i) => `ec2.regions.eu-north-1.instances.i-${(i * 7 + n) % 40_000}.user_data`);
  const findings = Object.fromEntries(Array.from({ length: 100 }, (_, n) => [`rule-${n}`, { description: `Rule ${n}`, level: "danger", rationale: prose(2), items: items(n) }]));
  const scout = await timed("scoutsuite", `scoutsuite_results =\n${JSON.stringify({ account_id: "123456789012", provider_code: "aws", services: { ec2: { findings, regions: { "eu-north-1": { id: "eu-north-1", instances } } } } })}`);
  expect(scout.issues).toHaveLength(100);
  expect(scout.issues[0]!.affected).toHaveLength(1000);
});

describe("large tables with a format of somebody's own", () => {
  const column = (name: string) => ({ column: name });
  const format = {
    label: "Our tool",
    columns: ["Tittel", "Risiko", "Vert"],
    fields: { title: column("Tittel"), severity: column("Risiko"), target: column("Vert"), description: column("Beskrivelse"), evidence: column("Bevis"), references: column("Lenker"), recommendation: { text: "Fix it." } },
    words: [{ word: "Høy", means: "high" }, { word: "Lav", means: "low" }],
    together: "title",
  };
  const table = (rows: number, title: (i: number) => string, words: number) =>
    ["Tittel;Risiko;Vert;Beskrivelse;Bevis;Lenker", ...Array.from({ length: rows }, (_, i) => `${title(i)};${i % 3 ? "Høy" : "Lav"};${address(i)};"${prose(words)}\nøverst";"password=x ${i}";https://nordlys.example/${i % 50}`)].join("\r\n");
  const store = async (label: string, together: string) => (await plugin.call("saveFormat", { format: { ...format, label, together } })) as string;

  it("reads 50,000 rows", { timeout: 100_000 }, async () => {
    const r = await timed("csv", table(50_000, (i) => `Problem ${i % 400}`, 1), true, await store("Our tool", "title"));
    expect(r.issues).toHaveLength(400);
    expect(r.issues[0]!.affected).toHaveLength(125);
    expect(r.warnings).toEqual([]);
  });
  it("reads 25 MB in which no two rows are the same finding", { timeout: 100_000 }, async () => {
    const text = table(50_000, (i) => `Problem ${i}`, 9);
    expect(text.length).toBeGreaterThan(SIZE * 0.95);
    const r = await timed("csv", text, true, await store("Each", "none"));
    expect(r.issues).toHaveLength(5000);
    expect(r.warnings).toEqual(["The file has 50000 different problems. Only the 5000 most severe were read."]);
  });
});
