import type { InventoryAsset, InventoryCertificate, InventoryEndpoint, InventoryService } from "@flawtrail/plugin-kit";
import { certificate, dnsName, dnsNames, fromCpe, httpName, list, moment, newest, said, text, tlsName, whole } from "../../shared/src/assets.ts";

// What Shodan has about a host, as an asset: its answer about one address, or the banners in an export. All of it stays with
// the asset as Shodan wrote it. The CVEs that it thinks belong to a version are only there: nobody checked them.

export const FORMAT = "shodan.host/1";

export interface Banner {
  ip_str?: string;
  port?: number;
  transport?: string;
  product?: string;
  version?: string;
  os?: string | null;
  cpe23?: string[];
  data?: string;
  timestamp?: string;
  hostnames?: string[];
  org?: string;
  isp?: string;
  asn?: string;
  _shodan?: { module?: string };
  cloud?: { provider?: string; region?: string };
  location?: { country_code?: string };
  http?: { status?: number; title?: string | null; server?: string | null; host?: string; location?: string; components?: Record<string, unknown>; redirects?: { host?: string; location?: string; data?: string }[] };
  ssl?: {
    cert?: { subject?: Record<string, string>; issuer?: Record<string, string>; issued?: string; expires?: string; fingerprint?: { sha256?: string }; extensions?: { name?: string; data?: string }[] };
    chain_sha256?: string[];
    versions?: string[];
    alpn?: string[] | null;
    jarm?: string;
    ja3s?: string;
  };
  ssh?: { fingerprint?: string; hassh?: string; type?: string };
}
export interface Host extends Omit<Banner, "data" | "port"> {
  country_code?: string;
  last_update?: string;
  data?: Banner[];
}

export function readHost(h: Host): InventoryAsset {
  const banners = list(h.data);
  const first = <T>(read: (b: Omit<Banner, "data">) => T | null | undefined) => read(h) ?? banners.map(read).find((v) => v !== null && v !== undefined);
  const cloud = first((b) => b.cloud);
  const isp = text(first((b) => b.isp), 200);
  const country = h.country_code ?? first((b) => b.location?.country_code);
  // Two banners of one port are two ways to ask it, such as by another name. The newest says what it is.
  const ports = Map.groupBy(
    banners.toSorted((a, b) => (moment(b.timestamp) ?? "").localeCompare(moment(a.timestamp) ?? "")),
    (b) => `${b.port} ${b.transport ?? "tcp"}`,
  );
  return {
    type: "ip",
    value: h.ip_str!,
    ...said({
      observedAt: newest([moment(h.last_update), ...banners.map((b) => moment(b.timestamp))]),
      names: dnsNames([...list(h.hostnames), ...banners.flatMap((b) => list(b.hostnames))]),
      os: text(first((b) => b.os), 200),
    }),
    hosting: said({
      provider: text(cloud?.provider, 200) ?? isp ?? text(first((b) => b.org), 200),
      region: text(cloud?.region, 100),
      asn: whole(Number(/^AS(\d+)$/i.exec(first((b) => b.asn) ?? "")?.[1] ?? Number.NaN), 4_294_967_295),
      asnName: isp,
      country: text(country, 60),
    }),
    services: [...ports.values()].flatMap(service),
    record: { format: FORMAT, data: { ...h, data: banners.map(withoutPictures) } },
  };
}

/** A picture of the page is in the banner as text, and as large as everything else together. */
function withoutPictures(b: Banner & { screenshot?: { data?: unknown }; opts?: Record<string, unknown> }): Banner {
  const { screenshot, opts, ...rest } = b;
  const { screenshot: _, ...others } = opts ?? {};
  return { ...rest, ...(screenshot && { screenshot: { ...screenshot, data: undefined } }), ...(Object.keys(others).length && { opts: others }) };
}

const TRANSPORTS: Record<string, "tcp" | "udp" | "sctp"> = { tcp: "tcp", udp: "udp", sctp: "sctp" };

function service(all: Banner[]): InventoryService[] {
  const [b] = all as [Banner];
  const port = whole(b.port, 65_535);
  const transport = TRANSPORTS[b.transport?.toLowerCase() ?? "tcp"];
  if (port === undefined || !transport) return [];
  const { ssl, ssh } = b;
  // cpe:2.3:… says who made it, and which of them the version is of.
  const software = [...new Set(list(b.cpe23))].flatMap((cpe) => fromCpe(cpe) ?? []).slice(0, 100);
  // "-TLSv1.1" is one that it doesn't speak.
  const tls = list(ssl?.versions).filter((v) => !v.startsWith("-")).map(tlsName);
  const alpn = list(ssl?.alpn).map((p) => (p === "h2" ? "HTTP/2" : /^http\//.test(p) ? httpName(p) : undefined));
  const prints = [
    { kind: "JA3S", value: text(ssl?.ja3s, 500) },
    { kind: "JARM", value: text(ssl?.jarm, 500) },
    { kind: text(ssh?.type, 40) ?? "SSH key", value: text(ssh?.fingerprint, 500) },
    { kind: "HASSH", value: text(ssh?.hassh, 500) },
  ];
  return [
    {
      port,
      transport,
      ...said({
        name: text(nameOf(b), 100),
        product: text(b.product, 200),
        version: text(b.version, 100),
        tls: ssl ? true : undefined,
        protocols: [...new Set([...tls, ...alpn].filter((v): v is string => !!v))].slice(0, 40),
        banner: text(b.data, 20_000),
        fingerprints: prints.flatMap((p) => (p.value ? [{ kind: p.kind, value: p.value }] : [])),
        software,
        certificate: readCertificate(ssl),
        endpoints: all.flatMap(endpoint).slice(0, 500),
        observedAt: moment(b.timestamp),
      }),
    },
  ];
}

/** Shodan names the module that asked: "https-simple-new", "ssh", or "auto" when it didn't know what it would find. */
function nameOf(b: Banner): string | undefined {
  if (b.http) return b.ssl ? "https" : "http";
  const module = b._shodan?.module?.toLowerCase().replace(/-simple.*$/, "");
  return module && !["auto", "unknown", "http", "https"].includes(module) ? module : undefined;
}

function endpoint(b: Banner): InventoryEndpoint[] {
  const { http } = b;
  if (!http) return [];
  return [
    said({
      host: dnsName(http.host),
      path: text(http.location, 1000) ?? "/",
      kind: "http",
      observedAt: moment(b.timestamp),
      technologies: Object.keys(http.components ?? {}).flatMap((c) => text(c, 200) ?? []).slice(0, 100),
      responses: [
        // Where it was sent first, and then where it ended.
        ...list(http.redirects).slice(0, 20).map((r) => said({ url: text(r.host && r.location?.startsWith("/") ? `${b.ssl ? "https" : "http"}://${r.host}${r.location}` : r.location, 2000), status: whole(Number(/^HTTP\/[\d.]+ (\d{3})/.exec(r.data ?? "")?.[1] ?? Number.NaN)) })),
        said({ status: whole(http.status, 999), title: text(http.title, 500), server: text(http.server, 300) }),
      ].filter((r) => Object.keys(r).length),
    }),
  ];
}

const DN = ["C", "ST", "L", "O", "OU", "CN"];
const distinguished = (o: Record<string, string> | undefined) => text(Object.entries(o ?? {}).toSorted(([a], [b]) => (DN.indexOf(a) + 1 || 9) - (DN.indexOf(b) + 1 || 9)).map(([k, v]) => `${k}=${v}`).join(", "), 1000);

function readCertificate(ssl: Banner["ssl"]): InventoryCertificate | undefined {
  const c = ssl?.cert;
  if (!c) return undefined;
  const others = altNames(c.extensions?.find((e) => e.name === "subjectAltName")?.data ?? "");
  return certificate(c.fingerprint?.sha256, {
    subject: distinguished(c.subject),
    issuer: distinguished(c.issuer),
    names: (others.length ? others : [text(c.subject?.CN, 253) ?? ""]).filter((n) => /^(?:\*\.)?[^\s*]+\.[^\s*]+$/.test(n)).slice(0, 500),
    notBefore: moment(c.issued),
    notAfter: moment(c.expires),
    chain: list(ssl.chain_sha256).flatMap((s) => text(s, 100) ?? []).slice(0, 20),
  });
}

/** The names in a certificate, from the bytes of the extension as Python writes them: 0\x1a\x82\x0eportal.example… */
export function altNames(data: string): string[] {
  const bytes = data.replace(/\\(?:x([0-9a-f]{2})|([nrt\\'"]))/gi, (_, hex: string | undefined, c: string) => (hex ? String.fromCharCode(Number.parseInt(hex, 16)) : ({ n: "\n", r: "\r", t: "\t" }[c] ?? c)));
  let at = 0;
  const length = () => {
    const first = bytes.charCodeAt(at++);
    if (first < 0x80) return first;
    let n = 0;
    for (let more = first & 0x7f; more > 0; more--) n = n * 256 + bytes.charCodeAt(at++);
    return n;
  };
  const names: string[] = [];
  if (bytes.charCodeAt(at++) !== 0x30) return names;
  length();
  while (at < bytes.length) {
    const tag = bytes.charCodeAt(at++);
    const n = length();
    if (!(n >= 0) || at + n > bytes.length) break;
    // 2: a DNS name. The others are addresses and what programs call themselves.
    if (tag === 0x82) names.push(bytes.slice(at, at + n));
    at += n;
  }
  return names;
}

const isBanner = (v: unknown): v is Banner => !!v && typeof v === "object" && typeof (v as Banner).ip_str === "string" && typeof (v as Banner).port === "number";
const isHost = (v: unknown): v is Host => !!v && typeof v === "object" && typeof (v as Host).ip_str === "string" && Array.isArray((v as Host).data);

/** The hosts in a file: an answer about one address, or the banners of a download, one on each line. */
export function hostsIn(parts: unknown[]): Host[] {
  const hosts: Host[] = [];
  const banners = new Map<string, Banner[]>();
  const look = (v: unknown, deep = 2): void => {
    if (isHost(v)) hosts.push(v);
    else if (isBanner(v)) banners.set(v.ip_str!, [...(banners.get(v.ip_str!) ?? []), v]);
    else if (Array.isArray(v)) v.forEach((x) => look(x, deep));
    else if (v && typeof v === "object" && deep && "matches" in v) look((v as { matches: unknown }).matches, deep - 1);
  };
  for (const part of parts) look(part);
  return [...hosts, ...[...banners].map(([ip_str, data]) => ({ ip_str, data }))];
}
