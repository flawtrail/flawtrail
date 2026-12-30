import { describe, expect, it } from "vitest";
import { documents } from "../../shared/src/assets.ts";
import { altNames, hostsIn, readHost } from "../src/host.ts";
import { ALT_NAMES, banners, host, sha } from "./fixtures.ts";

const IP = "203.0.113.14";

describe("a host from Shodan", () => {
  const asset = readHost(host(IP));
  const on = (port: number) => asset.services!.find((s) => s.port === port)!;

  it("is who has the address, and what it is called", () => {
    expect(asset).toMatchObject({ type: "ip", value: IP, observedAt: "2026-12-30T01:06:38.522671Z", names: ["vm-14.harbour.example"], os: "Linux", hosting: { provider: "Harbour Hosting AS", asn: 64496, asnName: "Harbour Hosting AS", country: "NO" } });
  });

  it("takes the provider and region that Shodan knows of a cloud", () => {
    expect(readHost({ ...host(IP), data: [{ ...banners(IP)[0]!, cloud: { provider: "Amazon", region: "eu-north-1" } }] }).hosting).toMatchObject({ provider: "Amazon", region: "eu-north-1" });
  });

  it("has each port once, as the newest banner has it", () => {
    expect(asset.services!.map((s) => [s.port, s.transport, s.name, s.product, s.version, s.tls]).sort()).toEqual([
      [22, "tcp", "ssh", "OpenSSH", "9.9p1 Ubuntu 3ubuntu3.1", undefined],
      [443, "tcp", "https", "nginx", "1.28.0", true],
      [53, "udp", "dns-udp", undefined, undefined, undefined],
      [8443, "tcp", undefined, undefined, undefined, undefined],
    ]);
    expect(on(443).observedAt).toBe("2026-12-30T01:06:38.522671Z");
  });

  it("has the software, by its CPE name", () => {
    expect(on(22).software).toEqual([
      { cpe: "cpe:2.3:a:openbsd:openssh:9.9p1", part: "a", vendor: "openbsd", product: "openssh", version: "9.9p1" },
      { cpe: "cpe:2.3:o:canonical:ubuntu_linux", part: "o", vendor: "canonical", product: "ubuntu linux" },
    ]);
  });

  it("has the certificate, with the names in it, and only what the server speaks", () => {
    expect(on(443).certificate).toEqual({ sha256: sha("c"), subject: "O=Aster AS, CN=portal.aster.example", issuer: "C=NO, O=Example Trust, CN=Example CA 1", names: ["portal.aster.example", "*.aster.example"], notBefore: "2026-11-01T00:00:00Z", notAfter: "2027-01-30T23:59:59Z", chain: [sha("c"), sha("e")] });
    expect(on(443).protocols).toEqual(["TLS 1.2", "TLS 1.3", "HTTP/2", "HTTP/1.1"]);
    expect(on(443).fingerprints!.map((f) => f.kind)).toEqual(["JA3S", "JARM"]);
    expect(on(22).fingerprints!.map((f) => f.kind)).toEqual(["ssh-ed25519", "HASSH"]);
  });

  it("has a page for each way that the port was asked, with where it was sent first", () => {
    expect(on(443).endpoints).toEqual([
      { host: "portal.aster.example", path: "/login", kind: "http", observedAt: "2026-12-30T01:06:38.522671Z", technologies: ["Nginx", "Bootstrap"], responses: [{ url: "https://portal.aster.example/", status: 302 }, { status: 200, title: "Aster customer portal", server: "nginx" }] },
      { path: "/", kind: "http", observedAt: "2026-12-20T10:00:00.000000Z", responses: [{ status: 403, title: "403 Forbidden", server: "nginx" }] },
    ]);
  });

  it("keeps what Shodan wrote, but not the picture, and says nothing about vulnerabilities or exposure", () => {
    const { record, ...own } = asset;
    expect(record!.format).toBe("shodan.host/1");
    expect(JSON.stringify(record)).toContain("CVE-2026-0001");
    expect(JSON.stringify(record)).not.toContain("aGVsbG8=");
    expect(JSON.stringify(own)).not.toMatch(/CVE|exposure/);
  });
});

it("reads the names in a certificate from its bytes, and nothing from bytes that are broken", () => {
  expect(altNames(ALT_NAMES)).toEqual(["portal.aster.example", "*.aster.example"]);
  expect(altNames("")).toEqual([]);
  expect(altNames("0\\x7f\\x82\\x30portal")).toEqual([]);
  expect(altNames("hello")).toEqual([]);
});

describe("the hosts in a file", () => {
  it("are put together from the banners of a download, one on each line", () => {
    const file = [...banners("203.0.113.1"), ...banners("203.0.113.2")].map((b) => JSON.stringify(b)).join("\n");
    const hosts = hostsIn(documents(file));
    expect(hosts.map((h) => [h.ip_str, h.data!.length])).toEqual([["203.0.113.1", 5], ["203.0.113.2", 5]]);
    expect(readHost(hosts[0]!)).toMatchObject({ hosting: { provider: "Harbour Hosting AS", asn: 64496, country: "NO" }, observedAt: "2026-12-30T01:06:38.522671Z" });
  });
  it("are found in an answer about one address, a list, and the matches of a search", () => {
    expect(hostsIn(documents(JSON.stringify(host(IP)))).map((h) => h.ip_str)).toEqual([IP]);
    expect(hostsIn(documents(JSON.stringify([host(IP)]))).map((h) => h.ip_str)).toEqual([IP]);
    expect(hostsIn(documents(JSON.stringify({ matches: banners(IP), total: 5 }))).map((h) => h.ip_str)).toEqual([IP]);
    expect(hostsIn(documents('{"port":80}'))).toEqual([]);
  });
});
