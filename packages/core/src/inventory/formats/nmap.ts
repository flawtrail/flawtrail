import { domainKey } from "../names";
import { portRanges, type AssetReport, type CertificateReport } from "../report";
import { parseIp } from "../address";
import { port, texts, time, transport, whole, words, type Service } from "./build";
import type { Found, ReadOptions, Reader } from "./types";
import { XmlReader, child, children, type XmlNode } from "./xml";

// Nmap's XML (-oX), which RustScan hands on as well: https://nmap.org/book/output-formats-xml-output.html and its DTD.
// Hosts come one by one, so a run that was stopped halfway still says all it found until then.

/** Scans that say "open" when a port is. The others (ACK, FIN …) only tell something about a firewall. */
const LOOKS = new Set(["syn", "connect", "udp"]);
const SURE = 95;

export function nmapReader(found: Found, o: ReadOptions): Reader {
  const looked: { tcp?: Looked; udp?: Looked } = {};
  let ended: string | undefined;
  const xml = new XmlReader(new Set(["host"]), {
    open(name, attrs) {
      if (name === "scaninfo" && LOOKS.has(attrs.type ?? "") && (attrs.protocol === "tcp" || attrs.protocol === "udp")) looked[attrs.protocol] = lookedAt(attrs.services);
      if (name === "finished") {
        ended = attrs.time;
        if (attrs.exit === "error") found.note("failed", 1, attrs.errormsg);
      }
    },
    whole(node) {
      const asset = host(node, looked, o);
      if (asset) found.add(asset);
      else found.note("silent");
    },
  });
  return {
    feed: (text) => xml.feed(text),
    end() {
      xml.end();
      if (!ended || !xml.complete) found.note("cutOff");
    },
  };
}

function host(node: XmlNode, looked: { tcp?: Looked; udp?: Looked }, o: ReadOptions): AssetReport | null {
  const status = child(node, "status")?.attrs;
  const address = children(node, "address").find((a) => a.attrs.addrtype !== "mac");
  const ip = parseIp(address?.attrs.addr ?? "");
  if (!ip || status?.state !== "up") return null;
  const ports = child(node, "ports");
  const listed = children(ports, "port");
  const extra = children(ports, "extraports");
  // With -Pn every address counts as up. Only one that answered in some way is there.
  const answered = listed.some((p) => /^(?:open|closed|unfiltered)$/.test(child(p, "state")?.attrs.state ?? "")) || extra.some((e) => e.attrs.state === "closed" || e.attrs.state === "unfiltered");
  if (status.reason === "user-set" && !answered) return null;

  const observedAt = time(node.attrs.endtime) ?? time(node.attrs.starttime);
  const names = children(child(node, "hostnames"), "hostname");
  // What somebody typed as the target, and what the address is called in DNS.
  const [typed, reverse] = ["user", "PTR"].map((t) => names.find((n) => n.attrs.type === t && domainKey(n.attrs.name ?? ""))?.attrs.name);
  const services = listed.flatMap((p) => service(p, typed, o) ?? []);
  const os = system(node, listed);
  const scanned = node.attrs.timedout === "true" ? {} : { tcp: claim("tcp", looked.tcp, listed, extra), udp: claim("udp", looked.udp, listed, extra) };
  return {
    type: "ip",
    value: ip.text,
    ...(observedAt && { observedAt }),
    ...((reverse ?? typed) && { hostname: words(reverse ?? typed, 253) }),
    ...(names.length && { names: texts(names.map((n) => n.attrs.name).filter((n) => domainKey(n ?? "")), 200, 253) }),
    ...(os && { os }),
    ...(services.length && { services }),
    ...((scanned.tcp || scanned.udp) && { scanned: { ...(scanned.tcp && { tcp: scanned.tcp }), ...(scanned.udp && { udp: scanned.udp }) } }),
    // What its scripts said has no place of its own here.
    ...((child(node, "hostscript") || listed.some((p) => child(p, "script")) || child(node, "os")) && { record: { format: "nmap", data: plain(node) } }),
  };
}

/** The ports that a scan looked at. It is the same for all its hosts, so it is read once. */
interface Looked {
  text: string;
  /** Null: it can't be read. */
  ranges: [number, number][] | null;
}
/** A part of them is still true. */
const shortened = (ports: string) => (ports.length > 20_000 ? ports.slice(0, ports.lastIndexOf(",", 20_000)) : ports);
const lookedAt = (services: string | undefined): Looked | undefined => {
  const text = shortened(services ?? "");
  return text ? { text, ranges: portRanges(text) } : undefined;
};

/** The ports that were looked at and gave an answer that can be told apart. Undefined: nothing can be said. */
function claim(kind: "tcp" | "udp", all: Looked | undefined, listed: XmlNode[], extra: XmlNode[]): string | undefined {
  if (!all) return undefined;
  // "open|filtered": it may well be open, so it isn't missing either.
  const unsure = listed.filter((p) => p.attrs.protocol === kind && (child(p, "state")?.attrs.state ?? "").includes("|")).map((p): [number, number] => [Number(p.attrs.portid), Number(p.attrs.portid)]);
  for (const e of extra) {
    if (!(e.attrs.state ?? "").includes("|")) continue;
    const why = children(e, "extrareasons").filter((r) => !r.attrs.proto || r.attrs.proto === kind);
    if (!why.length && children(e, "extrareasons").length) continue;
    const these = why.map((r) => portRanges(r.attrs.ports ?? ""));
    // Older versions only say how many. For a scan of both kinds it isn't said of which.
    if (!these.length || these.some((r) => !r)) return undefined;
    for (const r of these) unsure.push(...r!);
  }
  if (unsure.length && !all.ranges) return undefined;
  const text = unsure.length ? without(all.ranges!, unsure).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(",") : all.text;
  return shortened(text) || undefined;
}
function without(ranges: [number, number][], holes: [number, number][]): [number, number][] {
  const sorted = [...holes].sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  let next = 0;
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    let from = a;
    // One that ended before this range is behind us for the next ones too.
    while (next < sorted.length && sorted[next]![1] < a) next++;
    for (let i = next; i < sorted.length && sorted[i]![0] <= b; i++) {
      if (sorted[i]![0] > from) out.push([from, sorted[i]![0] - 1]);
      from = Math.max(from, sorted[i]![1] + 1);
    }
    if (from <= b) out.push([from, b]);
  }
  return out;
}

/** What it runs, when Nmap is as good as sure. Otherwise its guesses are only in the record. */
function system(node: XmlNode, listed: XmlNode[]): string | undefined {
  const matches = children(child(node, "os"), "osmatch");
  const best = Math.max(0, ...matches.map((m) => whole(m.attrs.accuracy, 100) ?? 0));
  if (best >= SURE) {
    const top = matches.filter((m) => Number(m.attrs.accuracy) === best);
    if (top.length === 1) return words(top[0]!.attrs.name);
    const families = new Set(top.map((m) => child(m, "osclass")?.attrs.osfamily));
    if (families.size === 1) return words([...families][0]);
  }
  // What the services say about themselves, when they agree.
  const said = new Set(listed.flatMap((p) => words(child(p, "service")?.attrs.ostype) ?? []));
  return said.size === 1 ? [...said][0] : undefined;
}

function service(p: XmlNode, host: string | undefined, o: ReadOptions): Service | null {
  const number = port(p.attrs.portid);
  const kind = transport(p.attrs.protocol);
  const state = child(p, "state")?.attrs.state;
  if (number === undefined || !kind || (state !== "open" && state !== "closed" && state !== "filtered")) return null;
  if (state !== "open") return { port: number, transport: kind, state };
  const s = child(p, "service");
  const a = s?.attrs ?? {};
  const scripts = new Map(children(p, "script").map((x) => [x.attrs.id ?? "", x]));
  const cert = scripts.get("ssl-cert");
  const tls = a.tunnel === "ssl" || !!cert;
  // Without -sV the name is only what usually runs on that port.
  const guessed = a.method !== "probed";
  const name = a.name === "http" && tls ? "https" : a.name === "unknown" || a.name === "tcpwrapped" ? undefined : a.name;
  const cpes = children(s, "cpe").flatMap((c) => words(c.text, 300) ?? []);
  const software = programs(a, cpes);
  const certificate = cert && certificateOf(cert, o);
  const title = scripts.get("http-title");
  const server = scripts.get("http-server-header");
  const heading = words(leaf(title, "title"), 500);
  const says = words(server?.children.find((c) => c.name === "elem")?.text ?? server?.attrs.output, 300);
  const response = {
    ...(heading && { title: heading }),
    ...(says && { server: says }),
  };
  const fingerprints = children(scripts.get("ssh-hostkey"), "table").flatMap((t) => {
    const [kind, value] = [words(leaf(t, "type"), 40), words(leaf(t, "fingerprint"), 500)];
    return kind && value ? [{ kind, value }] : [];
  });
  const banner = words(scripts.get("banner")?.attrs.output, 20_000);
  return {
    port: number,
    transport: kind,
    state,
    ...(name && { name: words(name, 100) }),
    ...(name && guessed && { guessed }),
    ...(words(a.product) && { product: words(a.product) }),
    ...(words(a.version, 100) && { version: words(a.version, 100) }),
    ...(tls && { tls }),
    ...(banner && { banner }),
    ...(software.length && { software }),
    ...(certificate && { certificate }),
    ...(fingerprints.length && { fingerprints: fingerprints.slice(0, 40) }),
    ...(Object.keys(response).length && { endpoints: [{ ...(host && { host: words(host, 253) }), path: "/", kind: "http", responses: [response] }] }),
  };
}

function programs(a: Record<string, string>, cpes: string[]): NonNullable<Service["software"]> {
  const read = cpes.map((cpe) => ({ cpe, bits: cpe.replace(/^cpe:\//, "").split(":").map(decode) }));
  const main = read.find((c) => c.bits[0] === "a") ?? read[0];
  const confidence = words(a.conf, 40);
  const own = words(a.product)
    ? [{ product: words(a.product), ...(words(a.version, 100) && { version: words(a.version, 100) }), ...(main && { cpe: main.cpe, part: words(main.bits[0], 20), ...(main.bits[1] && { vendor: words(main.bits[1]) }) }), ...(confidence && { confidence }), source: "nmap" }]
    : [];
  const others = read.filter((c) => c !== main || !own.length).map(({ cpe, bits }) => ({ cpe, ...(bits[0] && { part: words(bits[0], 20) }), ...(bits[1] && { vendor: words(bits[1]) }), ...(bits[2] && { product: words(bits[2]) }), ...(bits[3] && { version: words(bits[3], 100) }), source: "nmap" }));
  return [...own, ...others].slice(0, 100);
}
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** <elem key="…"> in a script's own output. */
const leaf = (n: XmlNode | undefined, key: string): string | undefined => n?.children.find((c) => c.name === "elem" && c.attrs.key === key)?.text.trim() || undefined;
const table = (n: XmlNode | undefined, key: string): XmlNode | undefined => n?.children.find((c) => c.name === "table" && c.attrs.key === key);
const dn = (t: XmlNode | undefined): string | undefined => {
  const short: Record<string, string> = { commonName: "CN", organizationName: "O", organizationalUnitName: "OU", countryName: "C", stateOrProvinceName: "ST", localityName: "L" };
  return words(t?.children.filter((c) => c.name === "elem" && c.text.trim()).map((c) => `${short[c.attrs.key ?? ""] ?? c.attrs.key}=${c.text.trim()}`).join(", "), 1000);
};

function certificateOf(script: XmlNode, o: ReadOptions): CertificateReport | undefined {
  // Reading the certificate itself is better than what a script wrote about it. Versions before 7.95 don't give its SHA-256 either.
  const der = pem(leaf(script, "pem") ?? "");
  const own = der && o.certificate?.(der);
  if (own) return own;
  const sha256 = leaf(script, "sha256")?.replaceAll(":", "").toLowerCase();
  if (!sha256 || !/^[0-9a-f]{64}$/.test(sha256)) return undefined;
  const extensions = table(script, "extensions")?.children ?? [];
  const alt = leaf(extensions.find((e) => leaf(e, "name") === "X509v3 Subject Alternative Name"), "value") ?? "";
  const names = texts([leaf(table(script, "subject"), "commonName"), ...alt.split(",").map((n) => /^\s*DNS:(.+)$/.exec(n)?.[1])].filter((n) => domainKey(n ?? "")), 500, 253);
  const [subject, issuer] = [dn(table(script, "subject")), dn(table(script, "issuer"))];
  const [notBefore, notAfter] = ["notBefore", "notAfter"].map((k) => time(leaf(table(script, "validity"), k)));
  return { sha256, ...(subject && { subject }), ...(issuer && { issuer }), ...(names.length && { names }), ...(notBefore && { notBefore }), ...(notAfter && { notAfter }) };
}

const BEGIN = "-----BEGIN CERTIFICATE-----";
/** The bytes between BEGIN and END CERTIFICATE. */
export function pem(text: string): Uint8Array | null {
  const [from, to] = [text.indexOf(BEGIN), text.indexOf("-----END CERTIFICATE-----")];
  return from < 0 || to < from ? null : bytes(text.slice(from + BEGIN.length, to));
}
export function bytes(base64: string): Uint8Array | null {
  const bare = base64.replace(/\s+/g, "");
  if (!bare || !/^[A-Za-z0-9+/]+={0,2}$/.test(bare)) return null;
  try {
    return Uint8Array.from(atob(bare), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** An element as JSON: attributes by their name, what is in it in lists by the name of the element. */
function plain(node: XmlNode): Record<string, unknown> {
  const out: Record<string, unknown> = { ...node.attrs };
  for (const c of node.children) {
    const list = (out[c.name] ??= []);
    if (Array.isArray(list)) list.push(plain(c));
  }
  const text = node.text.trim();
  if (text) out["#text"] = text;
  return out;
}
