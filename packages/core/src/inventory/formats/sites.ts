import { parseIp } from "../address";
import { domainKey } from "../names";
import { HTTP_METHODS, INVENTORY_LIMITS, type AssetReport, type CertificateReport } from "../report";
import { isRow, listOf, placeOf, port, texts, time, transport, whole, words, Together, type Building, type Endpoint, type Row, type Service } from "./build";
import { either, jsonReader } from "./ports";
import type { Found, ReadOptions, Reader } from "./types";
import { XmlReader, child, children, textIn, type XmlNode } from "./xml";

// Tools that look at websites, and the reports of vulnerability scanners: which hosts and services they were about.
// What they found wrong is for findings (../../security/imports), and nothing of it comes in here.

/** What a page or a finding was on. The address and the name are two assets, tied together by DNS. */
function site(all: Together, o: { url: string; ip?: string; seen?: string; port?: unknown; more?: Partial<Service>; page?: Endpoint }): { ip: Building | null; name: Building | null } | null {
  const place = placeOf(o.url);
  if (!place) return null;
  const address = place.type === "ip" ? parseIp(place.value) : parseIp(o.ip ?? "");
  const named = place.type === "ip" ? null : place.value;
  const ip = address ? all.at("ip", address.text, o.seen) : null;
  const name = named && place.type === "domain" ? all.at("domain", named, o.seen) : named && !ip ? all.at("host", named, o.seen) : null;
  if (ip && named) ip.names.add(named);
  if (ip && name && address) records(name, address.family === 4 ? "A" : "AAAA", [address.text]);
  const number = port(o.port) ?? place.port;
  // A host-only observation can describe an operation without claiming an address for that host.
  const owner = ip ?? (o.page?.method ? name : null);
  if (owner && number) {
    const old = owner.services.get(`${number}/tcp`)?.endpoints ?? [];
    const page = o.page && { ...(named && { host: named }), ...o.page };
    const there = page && old.some((e) => e.host === page.host && e.path === page.path && e.kind === page.kind && e.method === page.method);
    all.service(owner, number, "tcp", { tls: place.tls || undefined, name: place.tls === undefined ? undefined : place.tls ? "https" : "http", observedAt: o.seen, ...o.more, ...(page && !there && { endpoints: [...old, page].slice(0, 500) }) });
  }
  return { ip, name };
}
function records(b: Building, type: string, values: string[]): void {
  const dns = (b.asset.dns ??= []);
  for (const value of values) if (dns.length < 500 && !dns.some((r) => r.type === type && r.value === value)) dns.push({ type, value });
}

// ── httpx ──
// -json: runner/types.go in https://github.com/projectdiscovery/httpx, with the certificate as tlsx writes it.

export function httpxReader(found: Found): Reader {
  const all = new Together(found, { format: "httpx" });
  return jsonReader(
    found,
    [],
    (row) => {
      const url = words(row.url, 2000) ?? words(row.input, 2000);
      if (!url || row.failed === true) return found.note(url ? "silent" : "badLines", 1, url);
      const seen = time(row.timestamp);
      const [a, aaaa] = [texts(row.a, 50), texts(row.aaaa, 50)];
      const cdn = /^(?:cdn|waf)$/i.test(words(row.cdn_type) ?? "");
      const tls = isRow(row.tls) ? row.tls : undefined;
      const certificate = tls && certificateOf(tls);
      const tech = texts(row.tech, 100);
      const place = placeOf(url);
      const verb = words(row.method)?.toUpperCase();
      const method = HTTP_METHODS.find((m) => m === verb);
      // Only explicitly supplied, structured attachments go through the inventory route policy.
      const operation = method && isRow(row.openapi) ? row.openapi : undefined;
      const sample = method && (isRow(row.responseSample) || Array.isArray(row.responseSample)) ? row.responseSample : undefined;
      const response = {
        ...(method ? {} : { url }),
        ...(whole(row.status_code, 999) && { status: whole(row.status_code, 999) }),
        ...(typeof row.title === "string" && { title: row.title.slice(0, 500) }),
        ...(words(row.webserver, 300) && { server: words(row.webserver, 300) }),
        ...(whole(row.content_length) !== undefined && { size: whole(row.content_length) }),
        ...(row.http2 === true && { versions: ["HTTP/2"] }),
      };
      // Behind a CDN the address is the CDN's: it isn't this customer's, and neither is what is open there.
      const ip = cdn ? undefined : (words(row.host_ip) ?? (parseIp(words(row.host) ?? "") ? words(row.host) : undefined) ?? a[0] ?? aaaa[0]);
      if (cdn) found.note("cdn", 1, words(row.cdn_name));
      const got = site(all, {
        url, ip, seen, port: row.port,
        more: { ...(certificate && { certificate, tls: true }), ...(words(tls?.tls_version, 40) && { protocols: [words(tls!.tls_version, 40)!.replace(/^tls1(\d)$/, "TLS 1.$1")] }) },
        page: {
          ...(method && { method }), path: (method ? place?.path?.split("?")[0] : place?.path)?.slice(0, 1000) || "/",
          kind: "http", responses: [response], ...(tech.length && { technologies: tech }),
          ...(operation && { openapi: operation }), ...(sample && { responseSample: sample }),
        },
      });
      if (!got) return;
      if (got.name) {
        records(got.name, "A", a);
        records(got.name, "AAAA", aaaa);
        records(got.name, "CNAME", texts(row.cname, 20, 253).filter((c) => domainKey(c)));
        const { asset } = got.name;
        const known = (asset.certificates ??= []);
        if (certificate && known.length < INVENTORY_LIMITS.certificates && !known.some((c) => c.sha256 === certificate.sha256)) known.push(certificate);
        if (!known.length) delete asset.certificates;
        if (cdn && words(row.cdn_name)) asset.hosting = { provider: words(row.cdn_name) };
      }
      const asn = isRow(row.asn) ? row.asn : undefined;
      const number = whole(words(asn?.as_number)?.replace(/^AS/i, ""), 4_294_967_295);
      if (got.ip && asn) got.ip.asset.hosting = { ...(number && { asn: number }), ...(words(asn.as_name) && { asnName: words(asn.as_name) }), ...(words(asn.as_country, 60) && { country: words(asn.as_country, 60) }) };
      // Whole pages are no facts about an asset.
      const { body: _b, raw_body: _w, request: _q, response: _r, raw_header: _h, openapi: _operation, responseSample: _sample, ...rest } = row;
      // Do not retain a second copy of the path with credentials or query parameters in the source record.
      if (method) {
        for (const field of ["url", "input", "path", "location", "final_url"]) {
          const value = rest[field];
          if (typeof value === "string") rest[field] = value.split(/[?#]/, 1)[0]!.replace(/^(https?:\/\/)[^/]*@/i, "$1");
        }
      }
      const kept = got.name ?? got.ip;
      if (kept && kept.rows.length < 50) kept.rows.push(rest);
    },
    { end: () => all.done() },
  );
}
function certificateOf(tls: Row): CertificateReport | undefined {
  const sha256 = words(isRow(tls.fingerprint_hash) ? tls.fingerprint_hash.sha256 : undefined)?.toLowerCase();
  if (!sha256 || !/^[0-9a-f]{64}$/.test(sha256)) return undefined;
  const names = texts([tls.subject_cn, ...listOf(tls.subject_an)], 500, 253);
  const [notBefore, notAfter] = [time(tls.not_before), time(tls.not_after)];
  return { sha256, ...(words(tls.subject_dn, 1000) && { subject: words(tls.subject_dn, 1000) }), ...(words(tls.issuer_dn, 1000) && { issuer: words(tls.issuer_dn, 1000) }), ...(names.length && { names }), ...(words(tls.serial) && { serial: words(tls.serial) }), ...(notBefore && { notBefore }), ...(notAfter && { notAfter }) };
}

// ── Nuclei ──
// -jsonl and -json-export: pkg/output/output.go in https://github.com/projectdiscovery/nuclei

export function nucleiReader(found: Found): Reader {
  const all = new Together(found);
  return jsonReader(
    found,
    [],
    (row) => {
      const url = [row.url, row.host, row["matched-at"]].map((v) => words(v, 2000)).find((v) => v && placeOf(v));
      if (!url || !site(all, { url, ip: words(row.ip), seen: time(row.timestamp), port: row.port })) found.note("badLines", 1, url ?? words(row["template-id"]));
    },
    { end: () => all.done() },
  );
}

// ── Nessus ──
// .nessus, version 2: https://developer.tenable.com/docs/export-file-formats

export function nessusReader(found: Found): Reader {
  return xmlReader(found, ["ReportHost"], (node) => {
    const about = new Map(children(child(node, "HostProperties"), "tag").map((t) => [t.attrs.name ?? "", t.text.trim()]));
    const called = placeOf(node.attrs.name ?? "");
    const ip = parseIp(about.get("host-ip") ?? "") ?? (called?.type === "ip" ? parseIp(called.value) : null);
    const names = texts([about.get("host-fqdn"), about.get("hostname"), about.get("netbios-name"), called?.type === "ip" ? undefined : called?.value].filter((n) => domainKey(n ?? "")), 20, 253);
    if (!ip && !names.length) return found.note("badLines", 1, node.attrs.name);
    // The first says when in every time zone; older files only have the other.
    const seen = time(about.get("HOST_END_TIMESTAMP")) ?? nessusTime(about.get("HOST_END")) ?? time(about.get("HOST_START_TIMESTAMP")) ?? nessusTime(about.get("HOST_START"));
    const services = new Map<string, Service>();
    for (const item of children(node, "ReportItem")) {
      const [number, kind] = [port(item.attrs.port), transport(item.attrs.protocol)];
      // Port 0 is the host itself.
      if (!number || !kind) continue;
      const said = item.attrs.svc_name ?? "";
      const name = said.replace(/\?$/, "");
      const key = `${number}/${kind}`;
      if (services.get(key)?.name) continue;
      services.set(key, { port: number, transport: kind, state: "open", ...(name && name !== "unknown" && name !== "general" && { name: name === "www" ? "http" : name.slice(0, 100), ...(said.endsWith("?") && { guessed: true }) }) });
    }
    // Several answers, one on each line, mean that it isn't sure.
    const os = about.get("operating-system");
    const type = ip ? "ip" : (called?.type ?? "host");
    found.add({
      type,
      value: ip?.text ?? called?.value ?? names[0]!,
      ...(seen && { observedAt: seen }),
      ...(names.length && { hostname: names[0], names }),
      ...(os && !os.includes("\n") && { os: words(os) }),
      ...(ip && services.size && { services: [...services.values()] }),
    } satisfies AssetReport);
  });
}
/** "Thu Jun  4 14:08:21 2026": without a zone, so it is the scanner's own clock. The date is right either way. */
function nessusTime(raw: string | undefined): string | undefined {
  const [, month, day, clock, year] = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})\s+(\d{4})$/.exec(raw ?? "") ?? [];
  const m = "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(month ?? "?") / 3;
  return year && Number.isInteger(m) && m >= 0 ? time(`${year}-${String(m + 1).padStart(2, "0")}-${day!.padStart(2, "0")}T${clock}Z`) : undefined;
}

/** One thing after the other out of an XML file. */
function xmlReader(found: Found, names: string[], whole: (node: XmlNode) => void, more: { open?: (name: string, attrs: Record<string, string>) => void; end?: () => void } = {}): Reader {
  const xml = new XmlReader(new Set(names), { whole, ...(more.open && { open: more.open }) });
  return {
    feed: (text) => xml.feed(text),
    end() {
      xml.end();
      if (!xml.complete) found.note("cutOff");
      more.end?.();
    },
  };
}

// ── Burp ──
// "Report issues" as XML: the host of each issue, and its address.

export function burpReader(found: Found): Reader {
  const all = new Together(found);
  return xmlReader(
    found,
    ["issue"],
    (node) => {
      const url = textIn(node, "host");
      if (!site(all, { url, ip: child(node, "host")?.attrs.ip })) found.note("badLines", 1, url);
    },
    { end: () => all.done() },
  );
}

// ── ZAP ──
// The traditional report as JSON or XML: https://www.zaproxy.org/docs/desktop/addons/report-generation/report-traditional-json/

export function zapReader(found: Found): Reader {
  const all = new Together(found);
  const add = (name: string | undefined, host: string | undefined, number: unknown, ssl: unknown) => {
    const url = name && placeOf(name)?.port !== undefined ? name : `${String(ssl) === "true" ? "https" : "http"}://${host ?? ""}`;
    if (!site(all, { url, port: number })) found.note("badLines", 1, name ?? host);
  };
  return either({
    json: () => jsonReader(found, ["site"], (row, list) => void (list === "site" && add(words(row["@name"], 2000), words(row["@host"], 253), row["@port"], row["@ssl"])), { end: () => all.done() }),
    xml: () => xmlReader(found, [], () => {}, { open: (name, a) => void (name === "site" && add(a.name, a.host, a.port, a.ssl)), end: () => all.done() }),
  });
}

// ── SARIF ──
// https://docs.oasis-open.org/sarif/sarif/v2.1.0/ — hosts are in web requests and in locations that are addresses on the web.

export function sarifReader(found: Found): Reader {
  const all = new Together(found);
  const add = (raw: unknown) => {
    const url = words(raw, 2000);
    if (url && /^https?:\/\//i.test(url)) site(all, { url });
  };
  return jsonReader(
    found,
    ["runs"],
    (run, list) => {
      if (list !== "runs") return;
      for (const result of listOf(run.results).filter(isRow)) {
        add(isRow(result.webRequest) ? result.webRequest.target : undefined);
        for (const l of listOf(result.locations).filter(isRow)) {
          const at = isRow(l.physicalLocation) && isRow(l.physicalLocation.artifactLocation) ? l.physicalLocation.artifactLocation : {};
          add(at.uri);
        }
      }
    },
    { end: () => all.done() },
  );
}
