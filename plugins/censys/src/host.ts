import type { InventoryAsset, InventoryCertificate, InventoryEndpoint, InventoryService, InventorySoftware } from "@flawtrail/plugin-kit";
import { certificate, dnsName, dnsNames, httpName, list, moment, newest, said, text, tlsName, whole } from "../../shared/src/assets.ts";

// What Censys has about a host (version 3 of its platform), as an asset. Only what is used here is in the types. All of it
// stays with the asset as Censys wrote it, and what it says about vulnerabilities is only there: that a version is on a list
// isn't a finding.

export const FORMAT = "censys.host/3";

interface Attribute {
  vendor?: string;
  product?: string;
  version?: string;
  /** p1, of OpenSSH 9.9p1 */
  update?: string;
  part?: string;
  cpe?: string;
  confidence?: number;
  source?: string;
  evidence?: { data_path?: string; found_value?: string; literal_match?: string; negative?: boolean }[] | null;
}
interface Cert {
  fingerprint_sha256?: string;
  names?: string[] | null;
  parsed?: { subject_dn?: string; issuer_dn?: string; serial_number?: string; serial_number_hex?: string; validity_period?: { not_before?: string; not_after?: string } };
}
interface Endpoint {
  hostname?: string;
  ip?: string;
  path?: string;
  port?: number;
  endpoint_type?: string;
  scan_time?: string;
  http?: { uri?: string; protocol?: string; status_code?: number; status_reason?: string; headers?: Record<string, { headers?: string[] | null } | null> | null; html_title?: string; body_size?: number; body_hash_sha256?: string; body_hash_sha1?: string; supported_versions?: string[] | null };
}
interface Service {
  port?: number;
  protocol?: string;
  transport_protocol?: string;
  scan_time?: string;
  banner?: string;
  banner_hash_sha256?: string;
  software?: Attribute[] | null;
  cert?: Cert;
  tls?: { version_selected?: string; versions?: { version?: string }[] | null; ja3s?: string; ja4s?: string; presented_chain?: { fingerprint_sha256?: string }[] | null };
  jarm?: { fingerprint?: string };
  ssh?: { server_host_key?: { fingerprint_sha256?: string }; hassh_fingerprint?: string };
  endpoints?: Endpoint[] | null;
}
export interface Host {
  ip?: string;
  autonomous_system?: { asn?: number; name?: string; description?: string; organization?: string; country_code?: string };
  dns?: { names?: string[] | null; reverse_dns?: { names?: string[] | null } | null };
  location?: { country?: string; country_code?: string; city?: string };
  operating_system?: Attribute;
  services?: Service[] | null;
}

const isHost = (v: unknown): v is Host => !!v && typeof v === "object" && typeof (v as Host).ip === "string" && ["services", "autonomous_system", "location", "dns", "service_count", "whois"].some((k) => k in v);

export function readHost(h: Host): InventoryAsset {
  const services = list(h.services).flatMap(service);
  const as = h.autonomous_system;
  const holder = text(as?.organization || (as?.description || as?.name)?.split(" - ").at(-1), 200);
  const reverse = dnsNames(list(h.dns?.reverse_dns?.names));
  return {
    type: "ip",
    value: h.ip!,
    // Censys has a record of every address, also of those where nothing answers.
    ...(services.length ? said({ observedAt: newest(services.map((s) => s.observedAt)) }) : { seen: false as const }),
    ...said({
      hostname: reverse[0],
      names: dnsNames([...reverse, ...list(h.dns?.names)]),
      os: text([h.operating_system?.product, h.operating_system?.version].filter(Boolean).join(" ").replaceAll("_", " "), 200),
    }),
    hosting: said({ provider: holder, asn: whole(as?.asn, 4_294_967_295), asnName: holder, country: text(h.location?.country_code || as?.country_code, 60) }),
    services,
    record: { format: FORMAT, data: h },
  };
}

const TRANSPORTS: Record<string, "tcp" | "udp"> = { tcp: "tcp", udp: "udp", quic: "udp" };
/** What people call it: HTTP over TLS is https. */
const nameOf = (protocol: string, tls: boolean) => (protocol === "http" && tls ? "https" : protocol === "unknown" ? undefined : protocol);

function service(s: Service): InventoryService[] {
  const port = whole(s.port, 65_535);
  const transport = TRANSPORTS[s.transport_protocol?.toLowerCase() ?? "tcp"];
  // ICMP has no ports.
  if (port === undefined || !transport) return [];
  const tls = !!s.tls || !!s.cert;
  const known = list(s.software).filter((a) => a.product);
  const software = known.map(attribute).slice(0, 100);
  // What is on a page, such as Bootstrap, isn't what answers on the port.
  const answers = known.filter((a) => a.part !== "o" && list(a.evidence).some((e) => !/^http\.(?:body|html|favicon|network)/.test(e.data_path ?? "http.body")));
  const [main] = answers.toSorted((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0)).map(attribute);
  const endpoints = list(s.endpoints).slice(0, 500).map(endpoint);
  const versions = list(s.endpoints).flatMap((e) => list(e.http?.supported_versions).map(httpName));
  const prints = [
    { kind: "JA3S", value: text(s.tls?.ja3s, 500) },
    { kind: "JA4S", value: text(s.tls?.ja4s, 500) },
    { kind: "JARM", value: text(s.jarm?.fingerprint, 500) },
    { kind: "SSH key", value: text(s.ssh?.server_host_key?.fingerprint_sha256, 480) && `SHA256:${text(s.ssh?.server_host_key?.fingerprint_sha256, 480)}` },
    { kind: "HASSH", value: text(s.ssh?.hassh_fingerprint, 500) },
  ];
  return [
    {
      port,
      transport,
      ...said({
        name: text(nameOf(s.protocol?.toLowerCase() ?? "", tls), 100),
        product: main?.product,
        version: main?.version,
        tls: tls || undefined,
        protocols: [...new Set([...list(s.tls?.versions).map((v) => tlsName(v.version)), tlsName(s.tls?.version_selected), ...versions].filter((v): v is string => !!v))].slice(0, 40),
        banner: text(s.banner, 20_000),
        bannerSha256: text(s.banner_hash_sha256, 64),
        fingerprints: prints.flatMap((p) => (p.value ? [{ kind: p.kind, value: p.value }] : [])),
        software,
        certificate: s.cert && readCertificate(s.cert, list(s.tls?.presented_chain).flatMap((c) => text(c.fingerprint_sha256, 100) ?? [])),
        endpoints,
        observedAt: moment(s.scan_time),
      }),
    },
  ];
}

/** vendor "f5", product "nginx": as Censys has it, and with spaces where it has none. */
const word = (value: unknown, longest: number) => text(typeof value === "string" ? value.replaceAll("_", " ") : value, longest);
const attribute = (a: Attribute): InventorySoftware =>
  said({
    vendor: word(a.vendor, 200),
    product: word(a.product, 200),
    version: word(a.version && a.update ? `${a.version}${/^p\d/.test(a.update) ? "" : " "}${a.update}` : a.version, 100),
    part: text(a.part, 20),
    cpe: text(a.cpe, 300),
    confidence: text(a.confidence, 40),
    source: text(a.source, 100),
    evidence: list(a.evidence)
      .slice(0, 50)
      .map((e) => said({ path: text(e.data_path, 300), value: text(e.found_value, 2000), match: text(e.literal_match, 2000), negative: e.negative || undefined })),
  });

const readCertificate = (c: Cert, chain: string[]): InventoryCertificate | undefined =>
  certificate(c.fingerprint_sha256, {
    subject: text(c.parsed?.subject_dn, 1000),
    issuer: text(c.parsed?.issuer_dn, 1000),
    names: list(c.names).flatMap((n) => text(n, 253) ?? []).slice(0, 500),
    serial: text(c.parsed?.serial_number_hex || c.parsed?.serial_number, 200),
    notBefore: moment(c.parsed?.validity_period?.not_before),
    notAfter: moment(c.parsed?.validity_period?.not_after),
    chain: chain.slice(0, 20),
  });

function endpoint(e: Endpoint): InventoryEndpoint {
  const { http } = e;
  return said({
    // It asks the bare address too, and that is no name.
    host: dnsName(e.hostname),
    path: text(e.path, 1000) ?? "/",
    kind: text(e.endpoint_type, 40)?.toLowerCase(),
    observedAt: moment(e.scan_time),
    responses: http && [
      said({
        url: text(http.uri, 2000),
        protocol: httpName(http.protocol)?.slice(0, 20),
        status: whole(http.status_code, 999),
        reason: text(http.status_reason, 200),
        title: text(http.html_title, 500),
        server: text(header(http.headers, "server"), 300),
        size: whole(http.body_size),
        sha256: text(http.body_hash_sha256, 64),
        sha1: text(http.body_hash_sha1, 40),
        versions: list(http.supported_versions).flatMap((v) => httpName(v)?.slice(0, 20) ?? []).slice(0, 20),
      }),
    ],
  });
}
const header = (headers: NonNullable<Endpoint["http"]>["headers"], name: string) => list(Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1]?.headers)[0];

/** The hosts in a file: one, a list, an answer of the API, a search with its hits, or one on each line. */
export function hostsIn(parts: unknown[]): Host[] {
  const found: Host[] = [];
  const look = (v: unknown, deep: number): void => {
    if (isHost(v)) found.push(v);
    else if (Array.isArray(v)) v.forEach((x) => look(x, deep));
    else if (v && typeof v === "object" && deep) for (const key of ["result", "resource", "host_v1", "hits", "hosts", "resources"]) if (key in v) look((v as Record<string, unknown>)[key], deep - 1);
  };
  for (const part of parts) look(part, 5);
  return found;
}
