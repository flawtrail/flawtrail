import type { Banner, Host } from "../src/host.ts";

// In the shapes that Shodan answers with and downloads. The company, its addresses and everything about them is invented.

export const sha = (c: string) => c.repeat(64);

const about = { org: "Aster AS", isp: "Harbour Hosting AS", asn: "AS64496", hostnames: ["vm-14.harbour.example"], domains: ["harbour.example"], location: { city: "Oslo", country_code: "NO", country_name: "Norway" } };

/** What Python writes for the bytes of a certificate's names. */
export const ALT_NAMES = "0-\\x82\\x14portal.aster.example\\x82\\x0f*.aster.example\\x87\\x04\\xcb\\x00q\\x0e";

export const banners = (ip: string): Banner[] =>
  [
    {
      ...about, ip_str: ip, port: 22, transport: "tcp", product: "OpenSSH", version: "9.9p1 Ubuntu 3ubuntu3.1", os: "Linux", timestamp: "2026-12-26T17:16:38.524701", data: "SSH-2.0-OpenSSH_9.9p1 Ubuntu-3ubuntu3.1\nKey type: ssh-ed25519",
      cpe23: ["cpe:2.3:a:openbsd:openssh:9.9p1", "cpe:2.3:o:canonical:ubuntu_linux"], _shodan: { module: "ssh", ptr: true }, ssh: { type: "ssh-ed25519", fingerprint: "0a:1b:2c:3d:4e:5f:60:71:82:93:a4:b5:c6:d7:e8:f9", hassh: "b".repeat(32) },
    },
    {
      ...about, ip_str: ip, port: 443, transport: "tcp", product: "nginx", version: "1.28.0", os: null, timestamp: "2026-12-30T01:06:38.522671", data: "HTTP/1.1 200 OK\r\nServer: nginx\r\n", cpe23: ["cpe:2.3:a:f5:nginx:1.28.0"], _shodan: { module: "https", ptr: true },
      http: { status: 200, title: "Aster customer portal", server: "nginx", host: "portal.aster.example", location: "/login", components: { Nginx: { categories: ["Web servers"] }, Bootstrap: { categories: ["UI frameworks"], versions: ["5.3.3"] } }, redirects: [{ host: "portal.aster.example", location: "/", data: "HTTP/1.1 302 Found\r\nLocation: /login\r\n" }] },
      ssl: {
        cert: {
          subject: { CN: "portal.aster.example", O: "Aster AS" }, issuer: { C: "NO", CN: "Example CA 1", O: "Example Trust" }, serial: 4660, issued: "20261101000000Z", expires: "20270130235959Z", expired: false, fingerprint: { sha256: sha("c"), sha1: "c".repeat(40) },
          extensions: [{ critical: true, name: "keyUsage", data: "\\x03\\x02\\x05\\xa0" }, { name: "subjectAltName", data: ALT_NAMES }],
        },
        chain_sha256: [sha("c"), sha("e")], versions: ["-TLSv1", "-SSLv3", "-TLSv1.1", "TLSv1.2", "TLSv1.3"], alpn: ["h2", "http/1.1"], jarm: "f".repeat(62), ja3s: "d".repeat(32),
      },
      vulns: { "CVE-2026-0001": { verified: false } }, screenshot: { data: "aGVsbG8=", mime: "image/jpeg", hash: 1 },
    },
    // The same port by the bare address, some days earlier.
    { ...about, ip_str: ip, port: 443, transport: "tcp", timestamp: "2026-12-20T10:00:00.000000", data: "HTTP/1.1 403 Forbidden\r\n", _shodan: { module: "https" }, http: { status: 403, title: "403 Forbidden", server: "nginx", host: ip, location: "/" }, ssl: { versions: ["TLSv1.3"] } },
    { ...about, ip_str: ip, port: 53, transport: "udp", timestamp: "2026-12-29T06:19:27.748960", data: "\nRecursion: enabled", _shodan: { module: "dns-udp" } },
    { ...about, ip_str: ip, port: 8443, transport: "tcp", timestamp: "2026-12-29T06:19:27.748960", data: "SSL Error: TLSV1_ALERT", _shodan: { module: "https" } },
  ] as Banner[];

export const host = (ip: string): Host => ({ ...about, ip_str: ip, os: null, country_code: "NO", last_update: "2026-12-30T01:06:38.522671", tags: ["cloud"], ports: [22, 53, 443, 8443], data: banners(ip) }) as Host;
