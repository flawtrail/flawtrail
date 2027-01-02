import { describe, expect, it } from "vitest";
import { documents } from "../../shared/src/assets.ts";
import { hostsIn, readHost } from "../src/host.ts";
import { answer, host, print, quiet } from "./fixtures.ts";

const IP = "203.0.113.14";

describe("a host from Censys", () => {
  const asset = readHost(host(IP));

  it("is who has the address, where it is and what it is called", () => {
    expect(asset).toMatchObject({
      type: "ip",
      value: IP,
      hostname: "vm-14.harbour.example",
      names: ["vm-14.harbour.example", "portal.aster.example"],
      os: "ubuntu linux 24.04",
      hosting: { provider: "Harbour Hosting AS", asn: 64496, asnName: "Harbour Hosting AS", country: "NO" },
    });
  });

  it("was seen when Censys last got an answer on a port", () => {
    expect(asset.observedAt).toBe("2026-12-30T07:24:56Z");
    expect(asset.seen).toBeUndefined();
  });

  it("has its services by what people call them, and no port for ICMP", () => {
    expect(asset.services!.map((s) => [s.port, s.transport, s.name, s.product, s.version])).toEqual([
      [22, "tcp", "ssh", "openssh", "9.9p1"],
      [443, "tcp", "https", "nginx", "1.28.0"],
      [443, "udp", "quic", undefined, undefined],
    ]);
  });

  it("keeps the software with what shows it, also what speaks against it", () => {
    expect(asset.services![0]!.software).toEqual([
      { vendor: "openbsd", product: "openssh", version: "9.9p1", part: "a", cpe: "cpe:2.3:a:openbsd:openssh:9.9:p1:*:*:*:*:*:*", confidence: "0.75", source: "censys", evidence: [{ path: "ssh.endpoint_id.raw", value: "SSH-2.0-OpenSSH_9.9p1", match: "SSH-2.0-OpenSSH_9.9.1", negative: true }] },
    ]);
    expect(asset.services![1]!.software!.map((s) => s.product)).toEqual(["bootstrap", "nginx"]);
  });

  it("has the certificate, the fingerprints and what it speaks", () => {
    const web = asset.services![1]!;
    expect(web.certificate).toEqual({ sha256: print("c"), subject: "CN=portal.aster.example", issuer: "C=NO, O=Example Trust, CN=Example CA 1", names: ["portal.aster.example", "*.aster.example"], serial: "1234", notBefore: "2026-11-01T00:00:00Z", notAfter: "2027-01-30T23:59:59Z", chain: [print("e")] });
    expect(web.fingerprints!.map((f) => f.kind)).toEqual(["JA3S", "JA4S", "JARM"]);
    expect(web.protocols).toEqual(["TLS 1.2", "TLS 1.3", "HTTP/1.1", "HTTP/2"]);
    expect(asset.services![0]!.fingerprints).toEqual([{ kind: "SSH key", value: `SHA256:${print("a")}` }, { kind: "HASSH", value: "b".repeat(32) }]);
  });

  it("has a page for each name that was asked, and none for the bare address", () => {
    expect(asset.services![1]!.endpoints!.map((e) => [e.host, e.path, e.responses![0]!.status, e.responses![0]!.title, e.responses![0]!.server])).toEqual([
      [undefined, "/", 403, "403 Forbidden", "nginx"],
      ["portal.aster.example", "/", 200, "Aster customer portal", "nginx"],
    ]);
  });

  it("keeps everything as Censys wrote it, and says nothing about vulnerabilities or exposure", () => {
    expect(asset.record).toEqual({ format: "censys.host/3", data: host(IP) });
    const { record: _, ...own } = asset;
    expect(JSON.stringify(own)).not.toMatch(/CVE|exposure/);
  });

  it("doesn't say that an address is in use when nothing answered", () => {
    expect(readHost(quiet(IP))).toMatchObject({ seen: false, services: [], hosting: { provider: "Harbour Hosting AS" } });
    expect(readHost(quiet(IP)).observedAt).toBeUndefined();
  });

  it("cuts what is too long, and leaves out what it can't read", () => {
    const odd = { ...host(IP), dns: { names: null }, services: [{ port: 80, protocol: "HTTP", scan_time: "yesterday", banner: "x".repeat(30_000), software: null, cert: { fingerprint_sha256: "abc" }, endpoints: null }, { port: 99_999 }] } as Parameters<typeof readHost>[0];
    const { services } = readHost(odd);
    expect(services).toEqual([{ port: 80, transport: "tcp", name: "https", tls: true, banner: "x".repeat(20_000) }]);
  });
});

describe("the hosts in a file", () => {
  const ips = (file: string) => hostsIn(documents(file)).map((h) => h.ip);

  it("are found in one host, an answer, a list, a search and one on each line", () => {
    const [a, b] = [host("203.0.113.1"), host("203.0.113.2")];
    expect(ips(JSON.stringify(a))).toEqual([a.ip]);
    expect(ips(JSON.stringify(answer(a)))).toEqual([a.ip]);
    expect(ips(`\uFEFF${JSON.stringify([a, b])}`)).toEqual([a.ip, b.ip]);
    expect(ips(JSON.stringify({ result: { hits: [{ host_v1: { resource: a } }, { host_v1: { resource: b } }] } }))).toEqual([a.ip, b.ip]);
    expect(ips(`${JSON.stringify(a)}\r\n\r\nnot json\n${JSON.stringify(answer(b))}\n`)).toEqual([a.ip, b.ip]);
  });

  it("aren't found in something else", () => {
    expect(ips('{"ip":"203.0.113.1","name":"a list of our own"}')).toEqual([]);
    expect(ips("ip,name\n203.0.113.1,portal")).toEqual([]);
  });
});
