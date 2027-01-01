import { describe, expect, it } from "vitest";
import { assetSchema, prepareRoutes, routeSummary, type AssetReport } from "../src/inventory";
import { FORMAT_META, FileError, INVENTORY_FORMATS, PackedAssets, readInventoryFile, type FileRead, type ReadOptions } from "../src/inventory/formats";
import { stopwatch } from "./worked";

// All of it invented, written by hand after the documentation of each tool.

const utf8 = (s: string) => new TextEncoder().encode(s);
function* pieces(bytes: Uint8Array, size: number) {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}
const read = (text: string, o: ReadOptions = {}, size = 1 << 20) => readInventoryFile(pieces(utf8(text), size), o);
const assets = (r: FileRead) => r.assets as AssetReport[];
const one = (r: FileRead, value: string) => assets(r).find((a) => a.value === value)!;
const service = (a: AssetReport, port: number, transport = "tcp") => a.services?.find((s) => s.port === port && (s.transport ?? "tcp") === transport);
const note = (r: FileRead, what: string) => r.notes.find((n) => n.what === what);
const why = (p: Promise<unknown>) => p.then(() => "read", (e: unknown) => (e instanceof FileError ? e.why : String(e)));

const NMAP = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE nmaprun>
<!-- Nmap 7.95 scan initiated as: nmap -sS -sU -sV -O -oX scan.xml 10.42.16.0/24 -->
<nmaprun scanner="nmap" args="nmap -sS -sV" start="1780000000" version="7.95">
<scaninfo type="syn" protocol="tcp" numservices="5" services="22,80,443,8080-8081"/>
<scaninfo type="udp" protocol="udp" numservices="3" services="53,123,161"/>
<hosthint><status state="up" reason="arp-response"/><address addr="10.42.16.99" addrtype="ipv4"/></hosthint>
<host starttime="1780000000" endtime="1780000100"><status state="up" reason="echo-reply" reason_ttl="63"/>
<address addr="10.42.16.24" addrtype="ipv4"/><address addr="02:42:0A:2A:10:18" addrtype="mac" vendor="Invented"/>
<hostnames><hostname name="portal.aster.example" type="user"/><hostname name="vm-24.aster.example" type="PTR"/></hostnames>
<ports><extraports state="closed" count="1"><extrareasons reason="reset" count="1" proto="tcp" ports="8081"/></extraports>
<port protocol="tcp" portid="22"><state state="open" reason="syn-ack"/><service name="ssh" product="OpenSSH" version="9.6p1" extrainfo="protocol 2.0" ostype="Linux" method="probed" conf="10"><cpe>cpe:/a:openbsd:openssh:9.6p1</cpe><cpe>cpe:/o:linux:linux_kernel</cpe></service>
<script id="ssh-hostkey" output="256 SHA256:abc (ED25519)"><table><elem key="type">ssh-ed25519</elem><elem key="fingerprint">0f1e2d3c</elem></table></script></port>
<port protocol="tcp" portid="80"><state state="filtered" reason="no-response"/></port>
<port protocol="tcp" portid="443"><state state="open" reason="syn-ack"/><service name="http" product="nginx" version="1.27.2" tunnel="ssl" method="probed" conf="10"><cpe>cpe:/a:igor_sysoev:nginx:1.27.2</cpe></service>
<script id="http-title" output="Aster &amp; friends &lt;login&gt;"><elem key="title">Aster &amp; friends &lt;login&gt;</elem></script>
<script id="http-server-header" output="nginx/1.27.2"><elem>nginx/1.27.2</elem></script>
<script id="ssl-cert" output="Subject: commonName=portal.aster.example"><table key="subject"><elem key="commonName">portal.aster.example</elem><elem key="organizationName">Aster AS</elem></table><table key="issuer"><elem key="commonName">Invented CA</elem></table><table key="extensions"><table><elem key="name">X509v3 Subject Alternative Name</elem><elem key="value">DNS:portal.aster.example, DNS:*.aster.example</elem></table></table><table key="validity"><elem key="notBefore">2026-02-08T00:00:00</elem><elem key="notAfter">2027-02-08T23:59:59</elem></table><elem key="sha256">${"ab".repeat(32)}</elem></script></port>
<port protocol="tcp" portid="8080"><state state="open" reason="syn-ack"/><service name="http-proxy" method="table" conf="3"/></port>
<port protocol="udp" portid="53"><state state="open" reason="udp-response"/><service name="domain" method="table" conf="3"/></port>
<port protocol="udp" portid="161"><state state="open|filtered" reason="no-response"/></port></ports>
<os><osmatch name="Linux 6.1 - 6.8" accuracy="98" line="1"><osclass type="general purpose" vendor="Linux" osfamily="Linux" osgen="6.X" accuracy="98"/></osmatch><osmatch name="Linux 5.4" accuracy="93" line="2"/></os></host>
<host starttime="1780000000" endtime="1780000050"><status state="down" reason="no-response"/><address addr="10.42.16.25" addrtype="ipv4"/></host>
<host endtime="1780000060"><status state="up" reason="user-set"/><address addr="10.42.16.26" addrtype="ipv4"/><ports><extraports state="filtered" count="5"/></ports></host>
<host endtime="1780000070" timedout="true"><status state="up" reason="syn-ack"/><address addr="2001:DB8:0:0::5" addrtype="ipv6"/><ports><port protocol="tcp" portid="22"><state state="open"/></port></ports></host>
<runstats><finished time="1780000200" exit="success"/><hosts up="3" down="1" total="4"/></runstats>
</nmaprun>`;

describe("Nmap", () => {
  it("gives hosts, names, services and what they run", async () => {
    const r = await read(NMAP);
    expect(r.format).toBe("nmap");
    expect(assets(r).map((a) => a.value)).toEqual(["10.42.16.24", "2001:db8::5"]);
    expect(note(r, "silent")?.count).toBe(2);
    const a = one(r, "10.42.16.24");
    expect(a).toMatchObject({ type: "ip", hostname: "vm-24.aster.example", names: ["portal.aster.example", "vm-24.aster.example"], os: "Linux 6.1 - 6.8", observedAt: "2026-05-28T20:28:20Z" });
    expect(service(a, 22)).toMatchObject({ state: "open", name: "ssh", product: "OpenSSH", version: "9.6p1", fingerprints: [{ kind: "ssh-ed25519", value: "0f1e2d3c" }] });
    expect(service(a, 22)!.software).toEqual([
      { product: "OpenSSH", version: "9.6p1", cpe: "cpe:/a:openbsd:openssh:9.6p1", part: "a", vendor: "openbsd", confidence: "10", source: "nmap" },
      { cpe: "cpe:/o:linux:linux_kernel", part: "o", vendor: "linux", product: "linux_kernel", source: "nmap" },
    ]);
    expect(service(a, 80)).toEqual({ port: 80, transport: "tcp", state: "filtered" });
    expect(service(a, 443)).toMatchObject({
      name: "https", tls: true,
      certificate: { sha256: "ab".repeat(32), subject: "CN=portal.aster.example, O=Aster AS", issuer: "CN=Invented CA", names: ["portal.aster.example", "*.aster.example"], notAfter: "2027-02-08T23:59:59Z" },
      endpoints: [{ host: "portal.aster.example", path: "/", kind: "http", responses: [{ title: "Aster & friends <login>", server: "nginx/1.27.2" }] }],
    });
    expect(a.record?.format).toBe("nmap");
  });
  it("says that a name was guessed from the port", async () => {
    const a = one(await read(NMAP), "10.42.16.24");
    expect(service(a, 8080)).toMatchObject({ name: "http-proxy", guessed: true });
    expect(service(a, 22)!.guessed).toBeUndefined();
  });
  it("only says that ports were looked at when their answer can be told apart", async () => {
    const r = await read(NMAP);
    expect(one(r, "10.42.16.24").scanned).toEqual({ tcp: "22,80,443,8080-8081", udp: "53,123" });
    // It gave up on this one.
    expect(one(r, "2001:db8::5").scanned).toBeUndefined();
  });
  it("makes no claim for UDP when it only knows how many were unclear", async () => {
    const udp = (extra: string) => `<nmaprun scanner="nmap"><scaninfo type="udp" protocol="udp" services="1-200"/><host><status state="up" reason="echo-reply"/><address addr="10.42.1.1" addrtype="ipv4"/><ports>${extra}<port protocol="udp" portid="53"><state state="open"/></port></ports></host><runstats><finished time="1780000200"/></runstats></nmaprun>`;
    expect(one(await read(udp(`<extraports state="open|filtered" count="199"/>`)), "10.42.1.1").scanned).toBeUndefined();
    expect(one(await read(udp(`<extraports state="open|filtered" count="190"><extrareasons reason="no-response" count="190" proto="udp" ports="1-52,54-191"/></extraports>`)), "10.42.1.1").scanned).toEqual({ udp: "53,192-200" });
  });
  it("makes no claim for a scan that can't say open", async () => {
    const r = await read(NMAP.replace(`type="syn"`, `type="ack"`));
    expect(one(r, "10.42.16.24").scanned).toEqual({ udp: "53,123" });
  });
  it("gives what was found until a run was stopped", async () => {
    const r = await read(NMAP.slice(0, NMAP.indexOf("<host starttime=\"1780000000\" endtime=\"1780000050\">") + 40));
    expect(assets(r).map((a) => a.value)).toEqual(["10.42.16.24"]);
    expect(note(r, "cutOff")).toBeTruthy();
    expect(note(await read(NMAP.replace(`exit="success"`, `exit="error" errormsg="No route"`)), "failed")?.detail).toBe("No route");
  });
  it("doesn't guess an operating system it isn't sure of", async () => {
    const less = await read(NMAP.replaceAll(`accuracy="98"`, `accuracy="88"`));
    // What the service itself says.
    expect(one(less, "10.42.16.24").os).toBe("Linux");
    expect(one(await read(NMAP.replaceAll(`accuracy="98"`, `accuracy="88"`).replace(` ostype="Linux"`, "")), "10.42.16.24").os).toBeUndefined();
  });
  it("reads the certificate itself when it can", async () => {
    const text = NMAP.replace(`<elem key="sha256">${"ab".repeat(32)}</elem>`, `<elem key="pem">-----BEGIN CERTIFICATE-----&#xa;AQID&#xa;-----END CERTIFICATE-----</elem>`);
    const seen: number[][] = [];
    const r = await read(text, { certificate: (der) => (seen.push([...der]), { sha256: "cd".repeat(32) }) });
    expect(seen).toEqual([[1, 2, 3]]);
    expect(service(one(r, "10.42.16.24"), 443)!.certificate).toEqual({ sha256: "cd".repeat(32) });
    expect(service(one(await read(text), "10.42.16.24"), 443)).toMatchObject({ tls: true });
  });
  it("points to -oX for the other outputs", async () => {
    expect(await why(read("# Nmap 7.95 scan initiated Thu Jan  1 as: nmap -oN\nNmap scan report for 10.42.1.1\n"))).toBe("nmapText");
    expect(await why(read("Starting Nmap 7.95 ( https://nmap.org )\n"))).toBe("nmapText");
  });
});

describe("Masscan", () => {
  const json = `[
{   "ip": "10.42.3.7",   "timestamp": "1780000000", "ports": [ {"port": 443, "proto": "tcp", "status": "open", "reason": "syn-ack", "ttl": 51} ] },
{   "ip": "10.42.3.7",   "timestamp": "1780000005", "ports": [ {"port": 443, "proto": "tcp", "service": {"name": "title", "banner": "Aster portal"} } ] },
{   "ip": "10.42.3.7",   "timestamp": "1780000004", "ports": [ {"port": 22, "proto": "tcp", "service": {"name": "ssh", "banner": "SSH-2.0-OpenSSH_9.6"} } ] },
{   "ip": "10.42.3.8",   "timestamp": "1780000001", "ports": [ {"port": 53, "proto": "udp", "status": "open", "reason": "none", "ttl": 51} ] }`;
  it("puts the lines of one address together", async () => {
    const r = await read(`${json}\n]`);
    expect(r.format).toBe("masscan");
    expect(r.notes).toEqual([]);
    expect(assets(r).map((a) => a.value)).toEqual(["10.42.3.7", "10.42.3.8"]);
    const a = one(r, "10.42.3.7");
    expect(a.observedAt).toBe("2026-05-28T20:26:45Z");
    expect(service(a, 443)).toMatchObject({ state: "open", endpoints: [{ path: "/", kind: "http", responses: [{ title: "Aster portal" }] }] });
    expect(service(a, 22)).toMatchObject({ name: "ssh", banner: "SSH-2.0-OpenSSH_9.6" });
    expect(service(one(r, "10.42.3.8"), 53, "udp")).toMatchObject({ state: "open" });
    // It doesn't say which ports it looked at.
    expect(a.scanned).toBeUndefined();
  });
  it("forgives the comma too many, and a missing end", async () => {
    expect(assets(await read(`${json},\n]`))).toHaveLength(2);
    expect(assets(await read(`${json},\n{finished: 1}\n]`))).toHaveLength(2);
    const cut = await read(`${json},\n{ "ip": "10.42.3.9", "ti`);
    expect(assets(cut)).toHaveLength(2);
    expect(note(cut, "cutOff")).toBeTruthy();
  });
  it("reads XML and lines", async () => {
    const xml = `<?xml version="1.0"?>\n<!-- masscan v1.0 scan -->\n<nmaprun scanner="masscan" start="1780000000" version="1.0-BETA"  xmloutputversion="1.03">\n<scaninfo type="syn" protocol="tcp" />\n<host endtime="1780000000"><address addr="10.42.3.7" addrtype="ipv4"/><ports><port protocol="tcp" portid="80"><state state="open" reason="syn-ack" reason_ttl="51"/></port></ports></host>\n<host endtime="1780000001"><address addr="10.42.3.7" addrtype="ipv4"/><ports><port protocol="tcp" portid="80"><state state="open" reason="response" reason_ttl="51" /><service name="http.server" banner="nginx"></service></port></ports></host>\n<runstats>\n<finished time="1780000010" timestr="x" elapsed="13" />\n</runstats>\n</nmaprun>`;
    const r = await read(xml, { scanned: "1-1000" });
    expect(r.format).toBe("masscan");
    expect(assets(r)).toEqual([expect.objectContaining({ value: "10.42.3.7", scanned: { tcp: "1-1000" }, services: [expect.objectContaining({ port: 80, state: "open", endpoints: [{ path: "/", kind: "http", responses: [{ server: "nginx" }] }] })] })]);
    const lines = `{"ip":"10.42.3.7","timestamp":"1780000000","port":25,"proto":"tcp","rec_type":"status","data":{"status":"open","reason":"syn-ack","ttl":51}}\n{"ip":"10.42.3.7","timestamp":"1780000001","port":25,"proto":"tcp","rec_type":"banner","data":{"service_name":"smtp","banner":"220 mail.aster.example"}}\n`;
    expect(service(one(await read(lines), "10.42.3.7"), 25)).toMatchObject({ name: "smtp", banner: "220 mail.aster.example" });
  });
});

describe("Naabu and ZMap", () => {
  it("reads Naabu's lines", async () => {
    const r = await read(
      [
        `{"host":"portal.aster.example","ip":"192.0.2.10","timestamp":"2026-06-04T14:08:21.123456789Z","port":443,"protocol":"tcp","tls":true}`,
        `{"host":"shop.aster.example","ip":"192.0.2.10","timestamp":"2026-06-04T14:08:22Z","port":443,"protocol":"tcp","tls":true}`,
        `{"ip":"192.0.2.11","timestamp":"2026-06-04T14:08:22Z","port":22,"protocol":"tcp","tls":false,"name":"ssh","product":"OpenSSH","version":"9.6","cpes":["cpe:/a:openbsd:openssh:9.6"]}`,
        `{"host":"www.aster.example","ip":"198.51.100.1","timestamp":"2026-06-04T14:08:22Z","port":443,"protocol":"tcp","tls":false,"cdn":true,"cdn-name":"cloudflare"}`,
      ].join("\n"),
      { scanned: "1-65535" },
    );
    expect(r.format).toBe("naabu");
    expect(one(r, "192.0.2.10")).toMatchObject({ names: ["portal.aster.example", "shop.aster.example"], scanned: { tcp: "1-65535" }, services: [{ port: 443, tls: true }] });
    expect(service(one(r, "192.0.2.11"), 22)).toMatchObject({ name: "ssh", product: "OpenSSH", software: [{ product: "OpenSSH", version: "9.6", cpe: "cpe:/a:openbsd:openssh:9.6", source: "naabu" }] });
    // The CDN's address isn't the customer's.
    expect(one(r, "198.51.100.1")).toBeUndefined();
    expect(one(r, "www.aster.example").type).toBe("domain");
    expect(note(r, "cdn")).toMatchObject({ count: 1, detail: "cloudflare" });
  });
  it("reads ZMap's table and lines", async () => {
    const r = await read("saddr,sport,classification,success,timestamp_str\n10.42.5.1,443,synack,1,2026-06-04T14:08:21.000Z\n10.42.5.1,443,synack,1,2026-06-04T14:08:22.000Z\n10.42.5.2,443,rst,0,2026-06-04T14:08:21.000Z\n10.42.5.3,443,icmp,0,2026-06-04T14:08:21.000Z\n", { scanned: "443" });
    expect(r.format).toBe("zmap");
    expect(assets(r).map((a) => [a.value, a.services?.[0]?.state])).toEqual([["10.42.5.1", "open"], ["10.42.5.2", "closed"]]);
    expect(note(r, "silent")?.count).toBe(1);
    const lines = await read(`{"saddr":"10.42.5.1","sport":53,"classification":"udp","success":true,"timestamp_ts":1780000000}\n`);
    expect(service(one(lines, "10.42.5.1"), 53, "udp")).toMatchObject({ state: "open", observedAt: "2026-05-28T20:26:40Z" });
  });
  it("says when a list from ZMap doesn't name the port", async () => {
    const r = await read("saddr\n10.42.5.1\n10.42.5.2\n");
    expect(assets(r)).toHaveLength(2);
    expect(note(r, "noPorts")?.count).toBe(2);
  });
});

describe("httpx", () => {
  const line = (o: object) => JSON.stringify({ timestamp: "2026-06-04T16:08:21.5+02:00", port: "443", url: "https://portal.aster.example", input: "portal.aster.example", scheme: "https", host: "portal.aster.example", host_ip: "192.0.2.10", status_code: 200, failed: false, ...o });
  it("gives the address, the name and what ties them together", async () => {
    const r = await read([
      line({ title: "Portal", webserver: "nginx", tech: ["Vue.js", "Nginx:1.27"], a: ["192.0.2.10"], cname: ["lb.aster.example"], body: "<html>", tls: { tls_version: "tls13", subject_dn: "CN=portal.aster.example", subject_cn: "portal.aster.example", subject_an: ["portal.aster.example"], issuer_dn: "CN=Invented CA", serial: "0A:1B", not_before: "2026-02-08T00:00:00Z", not_after: "2027-02-08T00:00:00Z", fingerprint_hash: { sha256: "ef".repeat(32) } }, asn: { as_number: "AS64500", as_name: "INVENTED-NET", as_country: "NO" } }),
      line({ url: "https://portal.aster.example/login", title: "", status_code: 302 }),
    ].join("\n"));
    expect(r.format).toBe("httpx");
    const ip = one(r, "192.0.2.10");
    expect(ip).toMatchObject({ names: ["portal.aster.example"], hosting: { asn: 64500, asnName: "INVENTED-NET", country: "NO" } });
    expect(service(ip, 443)).toMatchObject({ name: "https", tls: true, protocols: ["TLS 1.3"], certificate: { sha256: "ef".repeat(32), serial: "0A:1B" } });
    expect(service(ip, 443)!.endpoints).toEqual([
      { host: "portal.aster.example", path: "/", kind: "http", responses: [{ url: "https://portal.aster.example", status: 200, title: "Portal", server: "nginx" }], technologies: ["Vue.js", "Nginx:1.27"] },
      // An empty title is an answer, and not the same as none.
      { host: "portal.aster.example", path: "/login", kind: "http", responses: [{ url: "https://portal.aster.example/login", status: 302, title: "" }] },
    ]);
    const name = one(r, "portal.aster.example");
    expect(name).toMatchObject({ type: "domain", dns: [{ type: "A", value: "192.0.2.10" }, { type: "CNAME", value: "lb.aster.example" }], certificates: [{ sha256: "ef".repeat(32) }] });
    expect(JSON.stringify(name.record)).not.toContain("<html>");
  });
  it("keeps methods distinct, omits raw bodies and takes only explicitly supplied JSON attachments", async () => {
    const url = "https://portal.aster.example/v1/accounts?test=private-query";
    const scan = await read([
      line({ url, method: "get", body: "raw-body", openapi: { operationId: "listAccounts" }, responseSample: [{ id: "sample-only" }] }),
      line({ url, method: "POST", response: "raw-response" }),
    ].join("\n"));
    const endpoints = service(one(scan, "192.0.2.10"), 443)!.endpoints;
    expect(endpoints).toMatchObject([
      { method: "GET", path: "/v1/accounts", openapi: { operationId: "listAccounts" }, responseSample: [{ id: "sample-only" }] },
      { method: "POST", path: "/v1/accounts" },
    ]);
    expect(JSON.stringify(assets(scan))).not.toMatch(/raw-body|raw-response|private-query/);
    expect(JSON.stringify(assets(scan).map(a => a.record))).not.toMatch(/listAccounts|sample-only/);
  });
  it("can keep a method on a named host without an IP address", async () => {
    const scan = await read(line({ method: "GET", host_ip: undefined }));
    expect(service(one(scan, "portal.aster.example"), 443)?.endpoints).toMatchObject([{ method: "GET", path: "/" }]);
  });
  it("leaves the addresses of a CDN alone, and sites that didn't answer", async () => {
    const r = await read([line({ cdn: true, cdn_name: "cloudflare", cdn_type: "waf", a: ["198.51.100.1"], host_ip: "198.51.100.1" }), line({ url: "https://old.aster.example", failed: true })].join("\n"));
    expect(assets(r)).toEqual([expect.objectContaining({ type: "domain", value: "portal.aster.example", hosting: { provider: "cloudflare" }, dns: [{ type: "A", value: "198.51.100.1" }] })]);
    expect(note(r, "silent")?.count).toBe(1);
  });
});

describe("API route attachments", () => {
  const parse = (fields: object) => assetSchema.parse({
    type: "ip", value: "192.0.2.10", services: [{ port: 443, endpoints: [{ path: "/v1/teams/{id}", method: "get", ...fields }] }],
  });
  it("cleans data before review and keeps examples out of summaries", () => {
    const asset = parse({
      path: "/v1/teams/{id}?session=private-query#fragment",
      openapi: { operationId: "getTeam", example: "private-example", responses: { default: { description: "Error" } } },
      responseSample: [{ contact: { email: "user@example.com", access_token: "secret" }, active: false }],
      responses: [{ status: 200, url: "https://example.com?session=private-query" }],
    });
    expect(prepareRoutes(asset)).toBeUndefined();
    const e = asset.services![0]!.endpoints![0]!;
    expect(e).toMatchObject({
      method: "GET", path: "/v1/teams/{id}", kind: "http",
      openapi: { operationId: "getTeam", responses: { default: { description: "Error" } } },
      responseSample: [{ contact: { email: "[removed]", access_token: "[removed]" }, active: false }],
    });
    expect(JSON.stringify(e)).not.toMatch(/private-query|private-example|fragment/);
    expect(routeSummary(e)).toEqual({ method: "GET", path: "/v1/teams/{id}", kind: "http", responses: [{ status: 200 }] });
  });
  it("rejects paths with authorities, unsafe keys, oversized samples and operations without a method", () => {
    for (const fields of [
      { path: "//outside.example" }, { path: "https://outside.example/" }, { host: "user@example.com" },
      { responseSample: { value: "ø".repeat(9000) } }, { responseSample: { user: { constructor: "invalid" } } },
      { openapi: { description: "x".repeat(65537) } }, { method: undefined, openapi: {} },
    ]) expect(prepareRoutes(parse(fields))).toBeTruthy();
  });
});

describe("our own format", () => {
  const asset = { type: "ip", value: "10.42.7.1", services: [{ port: 22 }] };
  it("reads one object, and what it says about itself", async () => {
    for (const space of [0, 2]) {
      const r = await read(JSON.stringify({ format: "flawtrail.inventory/1", run: { id: "ci-17", tool: "nightly", finishedAt: "2026-06-04T14:08:21Z" }, customer: "ASTER", network: "Office", assets: [asset, { type: "domain", value: "aster.example" }] }, null, space));
      expect(r).toMatchObject({ format: "flawtrail", run: { id: "ci-17", tool: "nightly", finishedAt: "2026-06-04T14:08:21Z" }, customer: "ASTER", network: "Office", notes: [] });
      expect(r.assets).toEqual([asset, { type: "domain", value: "aster.example" }]);
    }
  });
  it("reads what comes after the assets too", async () => {
    expect(await read(`{"assets":[${JSON.stringify(asset)}],"customer":"ASTER","format":"flawtrail.inventory/1"}`)).toMatchObject({ customer: "ASTER", assets: [asset] });
  });
  it("reads lines, and a bare list", async () => {
    const other = await read(JSON.stringify({ format: "flawtrail.inventory/1", assets: [{ ...asset, hostnames: ["portal"], services: [{ port: 53, protocol: "udp" }] }] }));
    expect(note(other, "columns"), "a property that isn't ours").toMatchObject({ count: 2, detail: "hostnames, services.protocol" });
    const lines = await read(`{"format":"flawtrail.inventory/1","customer":"ASTER"}\n${JSON.stringify(asset)}\n\nnot json\n${JSON.stringify(asset)}`);
    expect(lines).toMatchObject({ customer: "ASTER", notes: [{ what: "badLines", count: 1 }] });
    expect(lines.assets).toHaveLength(2);
    expect((await read(JSON.stringify([asset, asset]))).assets).toHaveLength(2);
  });
  it("refuses a newer version instead of guessing", async () => {
    expect(await why(read(`{"format":"flawtrail.inventory/2","assets":[]}`))).toBe("newer");
  });
  it("keeps an asset that is wrong for the intake to say so", async () => {
    expect((await read(`{"format":"flawtrail.inventory/1","assets":[{"type":"ip","value":"999.1.1.1"},{"value":7}]}`)).assets).toHaveLength(2);
  });
});

describe("CSV", () => {
  it("finds the separator, the columns and the quotes", async () => {
    const r = await read(`\uFEFFIP address;Host name;Port;Service;Owner;Tags;Cost centre;Region\r\n10.42.8.1;"db-01;old";5432;postgresql;ola@aster.example;"Production, Database";4711;north\r\n10.42.8.1;db-01;22/tcp;ssh;;;;\r\n;files.aster.example;;;;;;\r\n`, { fields: [{ key: "cost_centre", label: "Cost centre" }] });
    expect(r.format).toBe("csv");
    const a = one(r, "10.42.8.1");
    expect(a).toMatchObject({ owner: "ola@aster.example", tags: ["Production", "Database"], fields: { cost_centre: "4711" }, hosting: { region: "north" }, hostname: "db-01" });
    expect(a.services?.map((s) => [s.port, s.name])).toEqual([[5432, "postgresql"], [22, "ssh"]]);
    expect(one(r, "files.aster.example").type).toBe("domain");
  });
  it("keeps line breaks in quotes, and what looks like a formula as text", async () => {
    const r = await read(`name,ip,note\n"=1+1",10.42.8.2,"two\nlines, and ""quotes"""\n`, { fields: [{ key: "note", label: "Note" }] });
    expect(one(r, "10.42.8.2")).toMatchObject({ name: "=1+1", fields: { note: `two\nlines, and "quotes"` } });
  });
  it("keeps the assets of a large file packed, and gives each of them as it was", async () => {
    const assets = [{ type: "ip", value: "10.42.16.24", record: { data: { gone: null, no: false, none: 0, empty: "", list: [], text: "Ærlig \u{1F600}" } } }, 7, { type: "domain", value: "aster.example", name: "x".repeat(2_000_000) }, { type: "ip", value: "10.42.16.25", scanned: { tcp: "1-1024" } }, { type: "ip", value: "10.42.16.26", scanned: { tcp: "1-1024" } }, { type: "ip", value: "10.42.16.27", scanned: { udp: "53" } }];
    const packed = new PackedAssets();
    const r = await readInventoryFile([new TextEncoder().encode(JSON.stringify({ format: "flawtrail.inventory/1", assets }))], { into: packed });
    const plain = await read(JSON.stringify({ format: "flawtrail.inventory/1", assets }));
    expect(r.assets).toBe(packed);
    expect(Array.from({ length: packed.length }, (_, i) => packed.at(i))).toEqual(plain.assets);
    expect([packed.at(-1), packed.at(packed.length), packed.at(-9)]).toEqual([assets.at(-1), undefined, undefined]);
  });
  it("makes the assets of a large file smaller, and gives each of them back wherever one looks", () => {
    // Instead of a real one: puts each block away, and gives back the number to ask for it with.
    const away: Uint8Array[] = [];
    let unpacked = 0;
    const packed = new PackedAssets({
      pack: (block) => new Uint8Array([away.push(block.slice()) - 1]),
      unpack: ([n]) => (unpacked++, away[n!]!),
    });
    // The first is larger than a block, and one in the middle too.
    const asset = (i: number) => ({ type: "ip", value: `10.42.${i >> 8}.${i & 255}`, note: "Portal ".repeat(i === 0 || i === 9000 ? 200_000 : 50), scanned: { tcp: i % 2 ? "1-1024" : "443" } });
    for (let i = 0; i < 12_000; i++) packed.push(asset(i));
    expect(packed.length).toBe(12_000);
    for (const i of [0, 1, 8999, 9000, 9001, 11_999, 3, 0]) expect(packed.at(i)).toEqual(asset(i));
    expect(away.length).toBeGreaterThan(3);
    // Whoever goes through all of it unpacks each part once.
    unpacked = 0;
    for (let i = 0; i < packed.length; i += 7) packed.at(i);
    expect(unpacked).toBeLessThanOrEqual(away.length);
  });
  it("keeps the same address in two networks apart", async () => {
    const r = await read("ip,network,hostname,port\n10.42.8.1,Oslo,oslo-01,22\n10.42.8.1,Bergen,bergen-01,443\n10.42.8.1,oslo,,80\n");
    expect(assets(r).map((a) => [a.network, a.hostname, a.services?.map((s) => s.port)])).toEqual([["oslo", "oslo-01", [22, 80]], ["Bergen", "bergen-01", [443]]]);
  });
  it("knows a machine's own address from a network", async () => {
    const r = await read("ip,hostname\n10.42.8.5/32,db-01\n10.42.8.6/24,db-02\n10.42.9.0/24,\n2001:db8::5/128,db-03\n");
    expect(assets(r).map((a) => [a.type, a.value, a.hostname])).toEqual([["ip", "10.42.8.5", "db-01"], ["ip", "10.42.8.6", "db-02"], ["network", "10.42.9.0/24", undefined], ["ip", "2001:db8::5", "db-03"]]);
    expect(assets(await read("subnet,name\n10.42.8.6/24,Office\n")).map((a) => [a.type, a.value])).toEqual([["network", "10.42.8.0/24"]]);
  });
  it("reads the dates people write, and says which it can't", async () => {
    const r = await read("ip;sist sett\n10.42.8.1;04.06.2026\n10.42.8.2;4.6.2026 14:08\n10.42.8.3;2026-06-04\n10.42.8.4;04/06/2026\n10.42.8.5;32.13.2026\n10.42.8.6;\n");
    expect(assets(r).map((a) => a.observedAt)).toEqual(["2026-06-04T00:00Z", "2026-06-04T14:08Z", "2026-06-04T00:00Z", undefined, undefined, undefined]);
    expect(note(r, "dates")).toMatchObject({ count: 2, detail: "04/06/2026" });
  });
  it("names the columns it has no place for", async () => {
    const r = await read("ip,Rack,Colour\n10.42.8.3,B4,blue\n");
    expect(note(r, "columns")).toMatchObject({ count: 2, detail: "Rack, Colour" });
  });
  it("takes networks, names, URLs, applications and lists of ports", async () => {
    const r = await read(`type,value,ports,exposure\n,10.42.8.0/24,,internal\napplication,Customer portal,,\n,"https://portal.aster.example:8443/x",,\nip,10.42.8.4,"22, 80/tcp 53/udp",public\n`);
    expect(assets(r).map((a) => [a.type, a.value])).toEqual([["network", "10.42.8.0/24"], ["application", "Customer portal"], ["domain", "portal.aster.example"], ["ip", "10.42.8.4"]]);
    expect(one(r, "10.42.8.4").services?.map((s) => `${s.port}/${s.transport}`)).toEqual(["22/tcp", "80/tcp", "53/udp"]);
    expect(one(r, "10.42.8.4").exposure).toEqual([{ level: "exposed" }]);
    expect(one(r, "10.42.8.0/24").exposure).toEqual([{ level: "internal" }]);
  });
  it("reads what Excel wrote in Windows-1252, and what PowerShell wrote in UTF-16", async () => {
    const text = "ip,owner\n10.42.8.5,Bjørn Ås\n";
    const latin = Uint8Array.from(text, (c) => c.charCodeAt(0));
    expect(one(await readInventoryFile([latin]), "10.42.8.5").owner).toBe("Bjørn Ås");
    const wide = new Uint8Array([0xff, 0xfe, ...[...text].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    expect(one(await readInventoryFile(pieces(wide, 7)), "10.42.8.5").owner).toBe("Bjørn Ås");
  });
  it("says so when no column leads to an asset", async () => {
    expect(await why(read("Colour,Rack\nblue,B4\n"))).toBe("noColumns");
    expect(await why(read("Dear all,\nthis is a letter and not a scan.\n"))).toBe("unknown");
  });
});

describe("a list", () => {
  it("takes addresses, networks, ranges, names and URLs", async () => {
    const r = await read("# Aster AS\n10.42.9.1\n10.42.9.0/28   # office\n10.42.9.4-6\n10.42.9.6-10.42.9.7\n2001:db8::1\naster.example\n*.aster.example\nhttps://user:x@portal.aster.example/a?b=c\n10.42.9.9:8443\n10.42.9.30/32\n10.42.9.300\n");
    expect(r.format).toBe("list");
    expect(assets(r).map((a) => a.value)).toEqual(["10.42.9.1", "10.42.9.0/28", "10.42.9.4", "10.42.9.5", "10.42.9.6", "10.42.9.7", "2001:db8::1", "aster.example", "*.aster.example", "portal.aster.example", "10.42.9.9", "10.42.9.30"]);
    expect(service(one(r, "10.42.9.9"), 8443)).toBeTruthy();
    expect(note(r, "badLines")).toMatchObject({ count: 1, detail: "10.42.9.300" });
  });
  it("doesn't take a letter for a list, or a range for more than it may be", async () => {
    expect(await why(read("Dear all\nPlease look at 10.42.1.1 tomorrow\nThanks\n"))).toBe("unknown");
    const r = await read("10.0.0.0-10.255.255.255\n10.42.1.1\n", { format: "list" });
    expect(assets(r)).toHaveLength(1);
    expect(note(r, "badLines")?.count).toBe(1);
  });
});

describe("what scan reports for findings say about hosts", () => {
  it("Nessus", async () => {
    const r = await read(`<?xml version="1.0" ?><NessusClientData_v2><Policy><policyName>x</policyName></Policy><Report name="Aster"><ReportHost name="files.aster.example"><HostProperties><tag name="HOST_END">Thu Jun  4 14:08:21 2026</tag><tag name="operating-system">Microsoft Windows Server 2022 Standard</tag><tag name="host-ip">10.42.10.5</tag><tag name="host-fqdn">files.aster.example</tag><tag name="netbios-name">FILES</tag></HostProperties><ReportItem port="0" svc_name="general" protocol="tcp" severity="0" pluginID="1" pluginName="x"/><ReportItem port="445" svc_name="cifs" protocol="tcp" severity="0" pluginID="2" pluginName="x"/><ReportItem port="8443" svc_name="www?" protocol="tcp" severity="0" pluginID="3" pluginName="x"/><ReportItem port="445" svc_name="cifs" protocol="tcp" severity="3" pluginID="4" pluginName="x"/></ReportHost></Report></NessusClientData_v2>`);
    expect(r.format).toBe("nessus");
    expect(r.assets).toEqual([{ type: "ip", value: "10.42.10.5", observedAt: "2026-06-04T14:08:21Z", hostname: "files.aster.example", names: ["files.aster.example", "FILES"], os: "Microsoft Windows Server 2022 Standard", services: [{ port: 445, transport: "tcp", state: "open", name: "cifs" }, { port: 8443, transport: "tcp", state: "open", name: "http", guessed: true }] }]);
  });
  it("Nessus: the time that is the same everywhere, where there is one", async () => {
    const file = (tags: string) => `<NessusClientData_v2><Report name="Aster"><ReportHost name="10.42.10.5"><HostProperties>${tags}<tag name="HOST_END">Thu Jun  4 14:08:21 2026</tag></HostProperties><ReportItem port="22" svc_name="ssh" protocol="tcp"/></ReportHost></Report></NessusClientData_v2>`;
    expect(assets(await read(file(`<tag name="HOST_END_TIMESTAMP">1780574901</tag>`)))[0]!.observedAt).toBe("2026-06-04T12:08:21Z");
    expect(assets(await read(file("")))[0]!.observedAt).toBe("2026-06-04T14:08:21Z");
  });
  it("Burp, Nuclei, ZAP and SARIF", async () => {
    const burp = await read(`<?xml version="1.0"?>\n<!DOCTYPE issues [\n<!ELEMENT issues (issue*)>\n<!ATTLIST issues burpVersion CDATA "">\n]>\n<issues burpVersion="2026.1"><issue><host ip="192.0.2.10">https://portal.aster.example</host><path><![CDATA[/a]]></path></issue><issue><host ip="192.0.2.10">https://portal.aster.example</host></issue></issues>`);
    expect(burp.format).toBe("burp");
    expect(one(burp, "192.0.2.10")).toMatchObject({ names: ["portal.aster.example"], services: [{ port: 443, tls: true, name: "https" }] });
    const nuclei = await read(`{"template-id":"x","info":{},"type":"http","host":"https://portal.aster.example:8443","ip":"192.0.2.10","timestamp":"2026-06-04T14:08:21Z"}\n`);
    expect(nuclei.format).toBe("nuclei");
    expect(service(one(nuclei, "192.0.2.10"), 8443)).toMatchObject({ tls: true });
    const zap = `{"@programName":"ZAP","@version":"2.16","@generated":"x","site":[{"@name":"http://10.42.11.1:8080","@host":"10.42.11.1","@port":"8080","@ssl":"false","alerts":[]},{"@name":"https://portal.aster.example","@host":"portal.aster.example","@port":"443","@ssl":"true","alerts":[]}]}`;
    for (const text of [zap, `<?xml version="1.0"?><OWASPZAPReport version="2.16"><site host="10.42.11.1" name="http://10.42.11.1:8080" port="8080" ssl="false"><alerts/></site><site host="portal.aster.example" name="https://portal.aster.example" port="443" ssl="true"/></OWASPZAPReport>`]) {
      const r = await read(text);
      expect(r.format).toBe("zap");
      expect(service(one(r, "10.42.11.1"), 8080)).toMatchObject({ name: "http" });
      expect(one(r, "portal.aster.example").type).toBe("domain");
    }
    const sarif = await read(`{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"x"}},"results":[{"locations":[{"physicalLocation":{"artifactLocation":{"uri":"https://portal.aster.example/a"}}},{"physicalLocation":{"artifactLocation":{"uri":"src/a.ts"}}}],"webRequest":{"target":"http://10.42.11.2/"}}]}]}`);
    expect(sarif.format).toBe("sarif");
    expect(assets(sarif).map((a) => a.value)).toEqual(["10.42.11.2", "portal.aster.example"]);
  });
});

describe("a stranger's file", () => {
  const files: Record<string, string> = {
    nmap: NMAP,
    masscan: `[{"ip":"10.42.3.7","timestamp":"1780000000","ports":[{"port":443,"proto":"tcp","status":"open"}]},\n]`,
    flawtrail: `{"format":"flawtrail.inventory/1","assets":[{"type":"ip","value":"10.42.7.1","name":"\\"{[,\\\\"}],"customer":"ASTER"}`,
    csv: `ip,owner,note\r\n10.42.8.1,"Bjørn ""Ås"",\r\nx",1\r\n10.42.8.2,æøå,2\r\n`,
    list: "10.42.9.1\r\naster.example\r\n",
  };
  it("reads the same however it is cut into pieces", async () => {
    for (const [format, text] of Object.entries(files)) {
      const whole = await read(text);
      expect(whole.format).toBe(format);
      for (const size of [1, 2, 3, 7, 64, 1000]) expect(await read(text, {}, size), `${format} in pieces of ${size}`).toEqual(whole);
    }
  });
  it("also when it is longer than what is looked at first", async () => {
    const many = Array.from({ length: 3000 }, (_, i) => `10.42.${i >> 8}.${i & 255},host-${i},"a ""quoted"" one"`).join("\r\n");
    for (const size of [997, 65_536, 1 << 22]) {
      const r = await read(`ip,hostname,note\r\n${many}\r\n`, {}, size);
      expect(r.assets).toHaveLength(3000);
      expect(assets(r)[2999]).toMatchObject({ value: "10.42.11.183", hostname: "host-2999" });
    }
  });
  it("gives only what the intake can read, for each format", async () => {
    for (const text of Object.values(files)) for (const a of (await read(text)).assets) expect(assetSchema.safeParse(a).error).toBeUndefined();
  });
  it("cuts what is too long, and leaves out numbers that can't be", async () => {
    const long = "x".repeat(50_000);
    const r = await read(NMAP.replace("Linux 6.1 - 6.8", long).replace("OpenSSH", long).replace(`portid="8080"`, `portid="99999999999999999999"`).replace(`endtime="1780000100"`, `endtime="999999999999999999999"`).replace("Aster &amp; friends", long));
    const a = one(r, "10.42.16.24");
    expect(assetSchema.safeParse(a).error).toBeUndefined();
    expect(a.os).toHaveLength(200);
    expect(a.services?.map((s) => s.port)).toEqual([22, 80, 443, 53]);
    expect(a.observedAt).toBe("2026-05-28T20:26:40Z");
    const m = await read(`[{"ip":"10.42.3.7","timestamp":1e300,"ports":[{"port":-1,"proto":"tcp"},{"port":1e9,"proto":"tcp"},{"port":"80","proto":"tcp"}]},{"ip":"999.1.1.1","ports":[]},7]`, { format: "masscan" });
    expect(assets(m)).toEqual([{ type: "ip", value: "10.42.3.7", services: [{ port: 80, transport: "tcp", state: "open" }] }]);
    expect(note(m, "badLines")?.count).toBe(2);
  });
  it("never follows entities, and says what else it can't read", async () => {
    expect(await why(read(`<?xml version="1.0"?><!DOCTYPE nmaprun [<!ENTITY a SYSTEM "file:///x">]><nmaprun><host>&a;</host></nmaprun>`))).toBe("entities");
    expect(await why(read(""))).toBe("empty");
    expect(await why(read("  \n "))).toBe("empty");
    expect(await why(read("[]"))).toBe("empty");
    expect(await why(readInventoryFile([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])]))).toBe("packed");
    expect(await why(readInventoryFile([new Uint8Array([1, 0, 0, 7, 0, 0, 0, 9])]))).toBe("unknown");
    expect(await why(read("<html><body>Sign in</body></html>"))).toBe("otherXml");
    expect(await why(read(`{"hello":"world"}`))).toBe("unknown");
    expect(await why(read(`<nmaprun><host><a></b></host></nmaprun>`))).toBe("broken");
    expect(await why(read(`<nmaprun>${"<a>".repeat(5000)}`))).toBe("broken");
    expect(await why(read(NMAP, { format: "httpx" }))).toBe("notThis");
    expect(await why(read(`{"ip":"10.42.1.1","port":80,"protocol":"tcp"}`, { format: "nmap" }))).toBe("notThis");
    expect(await why(read(NMAP, { scanned: "all" }))).toBe("badPorts");
  });
  it("treats names like __proto__ as any other", async () => {
    const r = await read(`<nmaprun scanner="nmap"><host __proto__="x" constructor="y"><status state="up" reason="echo-reply"/><address addr="10.42.1.1" addrtype="ipv4"/><__proto__><polluted>1</polluted></__proto__></host><runstats><finished time="1780000000"/></runstats></nmaprun>`);
    expect(assets(r)).toHaveLength(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    await read(`{"format":"flawtrail.inventory/1","__proto__":{"polluted":1},"assets":[]}`);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("stops where it is told to", async () => {
    const list = Array.from({ length: 500 }, (_, i) => `10.42.1.${i % 250}\n10.42.2.${i % 250}`).join("\n");
    expect(await read(list, { most: 100 })).toMatchObject({ more: true });
    expect((await read(list, { most: 100 })).assets).toHaveLength(100);
    expect((await read(list, { most: 500 })).more).toBe(false);
  });
  it("takes its time in proportion to the size", async () => {
    // Things that a careless reader looks at again and again.
    const nasty = [
      `<nmaprun><host ${"a ".repeat(400_000)}`, `<nmaprun><host a="${"x".repeat(3_000_000)}`, `<nmaprun>${"<!--".repeat(300_000)}`, `<nmaprun><host>${"&".repeat(2_000_000)}`,
      `[${"[".repeat(150)}${"1,".repeat(500_000)}`, `{"ip":"${"\\\\".repeat(1_000_000)}`, `ip,note\n10.42.1.1,"${`""`.repeat(1_000_000)}`, `ip${",".repeat(1_000_000)}\n${",".repeat(1_000_000)}`, `10.42.1.1\n${"a-".repeat(1_000_000)}`,
    ];
    const xml = (inside: string) => `<nmaprun><scaninfo type="syn" protocol="tcp" services="1-1000"/>${inside}</nmaprun>`;
    const host = (i: number, more = "") => `<host><status state="up"/><address addr="10.${i >> 16}.${(i >> 8) & 255}.${i & 255}" addrtype="ipv4"/><ports><port protocol="tcp" portid="443"><state state="open"/>${more}</port></ports></host>`;
    nasty.push(
      "<a".repeat(300_000), "<!a>".repeat(200_000), `<?xml ${"<?".repeat(300_000)}`, `<!DOCTYPE a [${"[".repeat(500_000)}`, `a${" ".repeat(500_000)}b`, "#\u2028".repeat(200_000), `10.42.1.1 ${"#".repeat(500_000)}\n`, "[".repeat(500_000), ":".repeat(500_000),
      xml(host(1, `<script id="ssl-cert" output=""><elem key="pem">${"-----BEGIN CERTIFICATE-----".repeat(40_000)}</elem></script>`)),
      `<nmaprun><scaninfo type="syn" protocol="tcp" services="${Array.from({ length: 20_000 }, (_, i) => i * 3 + 1).join()}"/>${Array.from({ length: 3000 }, (_, i) => host(i)).join("")}</nmaprun>`,
      Array.from({ length: 5000 }, (_, i) => JSON.stringify({ timestamp: "2026-06-04T14:08:21Z", url: "https://portal.aster.example", input: "portal.aster.example", port: "443", tls: { subject_cn: `n${i}.aster.example`, fingerprint_hash: { sha256: i.toString(16).padStart(64, "0") } } })).join("\n"),
    );
    for (const text of nasty) {
      const took = stopwatch();
      await why(read(text, {}, 65_536));
      expect(took(), text.slice(0, 30)).toBeLessThan(4000);
    }
  });
  it("knows every format it names", () => {
    expect(Object.keys(FORMAT_META).sort()).toEqual([...INVENTORY_FORMATS].sort());
  });
});
