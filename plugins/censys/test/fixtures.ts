import type { Host } from "../src/host.ts";

// Hosts in the shape that Censys answers with. The company, its addresses and everything about them is invented.

export const print = (c: string) => c.repeat(64);

const software = (vendor: string, product: string, more: object = {}) => ({ source: "censys", confidence: 0.75, evidence: [{ data_path: "http.headers.value", found_value: product }], part: "a", vendor, product, cpe: `cpe:2.3:a:${vendor}:${product}:*:*:*:*:*:*:*:*`, ...more });

export const host = (ip: string): Host => ({
  ip,
  location: { continent: "Europe", country: "Norway", country_code: "NO", city: "Oslo" },
  autonomous_system: { asn: 64496, description: "HARBOUR - Harbour Hosting AS", bgp_prefix: "203.0.113.0/24", name: "HARBOUR - Harbour Hosting AS", country_code: "NO" },
  whois: { network: { handle: "NO-HARBOUR", name: "Harbour Hosting AS" } },
  dns: { names: ["portal.aster.example", "PORTAL.aster.example.", "*.aster.example"], reverse_dns: { names: ["vm-14.harbour.example"] } },
  operating_system: { vendor: "canonical", product: "ubuntu_linux", version: "24.04", part: "o" },
  service_count: 3,
  services: [
    {
      port: 22,
      protocol: "SSH",
      transport_protocol: "tcp",
      scan_time: "2026-12-29T15:31:10Z",
      banner: "SSH-2.0-OpenSSH_9.9p1 Ubuntu-3ubuntu3.1",
      banner_hash_sha256: print("1"),
      software: [
        { source: "censys", confidence: 1, evidence: [{ data_path: "protocol", found_value: "SSH", literal_match: "SSH" }], type: ["REMOTE_ACCESS"], part: "a" },
        software("openbsd", "openssh", { version: "9.9", update: "p1", cpe: "cpe:2.3:a:openbsd:openssh:9.9:p1:*:*:*:*:*:*", evidence: [{ data_path: "ssh.endpoint_id.raw", found_value: "SSH-2.0-OpenSSH_9.9p1", literal_match: "SSH-2.0-OpenSSH_9.9.1", negative: true }] }),
      ],
      ssh: { server_host_key: { fingerprint_sha256: print("a") }, hassh_fingerprint: "b".repeat(32) },
    },
    {
      port: 443,
      protocol: "HTTP",
      transport_protocol: "tcp",
      scan_time: "2026-12-30T07:24:56Z",
      banner: "HTTP/1.1 200 OK\r\nServer: nginx\r\n",
      software: [software("getbootstrap", "bootstrap", { version: "5.3.3", confidence: 0.9, evidence: [{ data_path: "http.body", found_value: "bootstrap.min.css" }] }), software("f5", "nginx", { version: "1.28.0" })],
      cert: {
        fingerprint_sha256: print("c"),
        names: ["portal.aster.example", "*.aster.example"],
        parsed: { subject_dn: "CN=portal.aster.example", issuer_dn: "C=NO, O=Example Trust, CN=Example CA 1", serial_number: "4660", serial_number_hex: "1234", validity_period: { not_before: "2026-11-01T00:00:00Z", not_after: "2027-01-30T23:59:59Z" } },
      },
      tls: { version_selected: "tlsv1_3", versions: [{ version: "tlsv1_2" }, { version: "tlsv1_3" }], ja3s: "d".repeat(32), ja4s: "t130200_1302_a56c5b993250", presented_chain: [{ fingerprint_sha256: print("e") }] },
      jarm: { fingerprint: "f".repeat(62) },
      endpoints: [
        {
          hostname: ip,
          port: 443,
          path: "/",
          endpoint_type: "HTTP",
          scan_time: "2026-12-30T07:24:56Z",
          http: { uri: `https://${ip}/`, protocol: "HTTP/1.1", status_code: 403, status_reason: "Forbidden", headers: { Server: { headers: ["nginx"] } }, html_title: "403 Forbidden", body_size: 146, body_hash_sha256: print("2"), body_hash_sha1: "3".repeat(40), supported_versions: ["HTTP/1.1"] },
        },
        {
          hostname: "portal.aster.example",
          port: 443,
          path: "/",
          endpoint_type: "HTTP",
          scan_time: "2026-12-30T06:00:00Z",
          http: { uri: "https://portal.aster.example/", protocol: "HTTP/2.0", status_code: 200, status_reason: "OK", headers: { server: { headers: ["nginx"] } }, html_title: "Aster customer portal", body_size: 5120, supported_versions: ["HTTP/1.1", "HTTP/2.0"] },
        },
      ],
      vulns: [{ id: "CVE-2026-0001" }],
    },
    { port: 443, protocol: "QUIC", transport_protocol: "quic", scan_time: "2026-12-28T01:00:00Z" },
    { port: 0, protocol: "ICMP", transport_protocol: "icmp", scan_time: "2026-12-30T08:00:00Z" },
  ],
} as Host);

/** Censys knows who has the address, and has never got an answer from it. */
export const quiet = (ip: string): Host => ({ ip, location: { country_code: "NO" }, autonomous_system: { asn: 64496, name: "HARBOUR", organization: "Harbour Hosting AS" } });

export const answer = (h: Host) => ({ result: { extensions: {}, resource: h } });
