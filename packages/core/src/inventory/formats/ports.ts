import { parseIp } from "../address";
import { domainKey } from "../names";
import { isRow, listOf, port, texts, time, transport, words, type Building, type Row, type Service, Together } from "./build";
import { JsonReader } from "./json";
import { bytes } from "./nmap";
import { FileError, type Found, type ReadOptions, type Reader } from "./types";
import { XmlReader, child, children } from "./xml";

// The fast port scanners. They write one line for each open port, in the order in which the answers came in.

/** For tools that write the same in more than one way: the first sign says which. */
export function either(kinds: { xml?: () => Reader; json?: () => Reader; text?: () => Reader }): Reader {
  let way: Reader | undefined;
  return {
    feed(text) {
      if (!way) {
        const first = text.trimStart()[0];
        if (!first) return;
        way = (first === "<" ? kinds.xml : first === "{" || first === "[" ? kinds.json : kinds.text)?.();
        if (!way) throw new FileError("notThis");
      }
      way.feed(text);
    },
    end: () => way?.end(),
  };
}

/** A reader of objects, each on its line or in a list, that notes what went wrong. */
export function jsonReader(found: Found, lists: string[], item: (row: Row, list: string) => void, more: { object?: (o: Row) => void; end?: () => void } = {}): Reader {
  const json = new JsonReader(new Set(lists), {
    item: (v, list) => (isRow(v) ? item(v, list) : Array.isArray(v) ? v.filter(isRow).forEach((x) => item(x, list)) : found.note("badLines")),
    ...(more.object && { object: more.object }),
  });
  return {
    feed: (text) => json.feed(text),
    end() {
      json.end();
      if (json.bad) found.note("badLines", json.bad);
      if (json.cut) found.note("cutOff");
      more.end?.();
    },
  };
}

// ── Masscan ──
// -oX, -oJ and -oD: src/out-xml.c, src/out-json.c and src/out-ndjson.c in https://github.com/robertdavidgraham/masscan

export function masscanReader(found: Found, o: ReadOptions): Reader {
  const all = new Together(found, o);
  const saw = (ip: string, seen: string | undefined, p: { port: unknown; proto: unknown; status?: unknown; name?: unknown; banner?: unknown }) => {
    const address = parseIp(ip);
    const b = address && all.at("ip", address.text, seen);
    if (!b) return address ? undefined : found.note("badLines", 1, ip);
    const [number, kind] = [port(p.port), transport(p.proto)];
    // An answer to a ping is a line as well, with port 0.
    if (number === undefined || !kind) return;
    const said = words(p.banner, 20_000);
    all.service(b, number, kind, { state: p.status === "closed" ? "closed" : "open", observedAt: seen, ...(words(p.name) && banner(all, b, number, kind, words(p.name)!, said, o)) });
  };
  const xml = () => {
    let ended = false;
    const read = new XmlReader(new Set(["host"]), {
      open: (name) => void (ended ||= name === "finished"),
      whole(node) {
        for (const p of children(child(node, "ports"), "port")) {
          const s = child(p, "service")?.attrs;
          saw(child(node, "address")?.attrs.addr ?? "", time(node.attrs.endtime), { port: p.attrs.portid, proto: p.attrs.protocol, status: child(p, "state")?.attrs.state, name: s?.name, banner: s?.banner });
        }
      },
    });
    return {
      feed: (text: string) => read.feed(text),
      end() {
        read.end();
        if (!ended) found.note("cutOff");
        all.done();
      },
    };
  };
  const json = () =>
    jsonReader(
      found,
      [],
      (row) => {
        // The last line of older versions: {finished: 1}
        if (!row.ip) return;
        const [ip, seen] = [words(row.ip) ?? "", time(row.timestamp)];
        if (!parseIp(ip)) return found.note("badLines", 1, ip);
        if (row.rec_type !== undefined) {
          const d = isRow(row.data) ? row.data : {};
          return void saw(ip, seen, { port: row.port, proto: row.proto, status: d.status, name: d.service_name, banner: d.banner });
        }
        for (const p of listOf(row.ports).filter(isRow)) {
          const s = isRow(p.service) ? p.service : {};
          saw(ip, seen, { port: p.port, proto: p.proto, status: p.status, name: s.name, banner: s.banner });
        }
      },
      { end: () => all.done() },
    );
  return either({ xml, json });
}

/** Masscan names what it read: http, title, X509 … */
function banner(all: Together, b: Building, port: number, kind: "tcp" | "udp" | "sctp", name: string, text: string | undefined, o: ReadOptions): Partial<Service> {
  const page = (r: { title?: string; server?: string }): Partial<Service> => {
    const old = b.services.get(`${port}/${kind}`)?.endpoints?.[0]?.responses?.[0];
    return { endpoints: [{ path: "/", kind: "http", responses: [{ ...old, ...r }] }] };
  };
  switch (name.toLowerCase()) {
    case "title":
      return text ? page({ title: text.slice(0, 500) }) : {};
    case "http.server":
      return text ? page({ server: text.slice(0, 300) }) : {};
    case "x509": {
      const der = bytes(text ?? "");
      const certificate = der && o.certificate?.(der);
      return { tls: true, ...(certificate && { certificate }) };
    }
    case "ssl":
    case "ssl3":
      return { tls: true };
    case "x509ca":
    case "vuln":
    case "unknown":
      return text && name === "unknown" ? { banner: text } : {};
    default:
      return { name: name.slice(0, 100), ...(text && { banner: text }) };
  }
}

// ── Naabu ──
// -json: pkg/runner/output.go in https://github.com/projectdiscovery/naabu

export function naabuReader(found: Found, o: ReadOptions): Reader {
  const all = new Together(found, o);
  return jsonReader(
    found,
    [],
    (row) => {
      const ip = parseIp(words(row.ip) ?? words(row.host) ?? "");
      if (!ip || row.is_dead_host === true) return ip ? undefined : found.note("badLines", 1, words(row.host));
      // The address is the CDN's, and so is whatever is open there.
      const name = domainKey(words(row.host, 253) ?? "");
      if (row.cdn === true) {
        found.note("cdn", 1, words(row["cdn-name"]));
        if (name?.includes(".")) all.at("domain", name, time(row.timestamp));
        return;
      }
      const seen = time(row.timestamp);
      const b = all.at("ip", ip.text, seen);
      if (!b) return;
      if (name) b.names.add(name);
      if (words(row.os) && !b.asset.os) b.asset.os = words(row.os);
      const number = port(row.port);
      if (!number) return;
      const [product, version] = [words(row.product), words(row.version, 100)];
      const cpes = texts(row.cpes, 20, 300);
      const service = words(row.name, 100);
      const tls = row.tls === true || row.tunnel === "ssl" || undefined;
      const state = words(row.state)?.toLowerCase();
      all.service(b, number, transport(row.protocol) ?? "tcp", {
        state: state === "closed" || state === "filtered" ? state : "open",
        observedAt: seen,
        name: service === "http" && tls ? "https" : service,
        guessed: service && row.method === "table" ? true : undefined,
        product,
        version,
        tls,
        banner: words(row.banner, 20_000),
        software: product || cpes.length ? [{ ...(product && { product }), ...(version && { version }), ...(cpes[0] && { cpe: cpes[0] }), source: "naabu" }] : undefined,
      });
    },
    { end: () => all.done() },
  );
}

// ── ZMap ──
// Its fields are chosen for each scan, "saddr" always among them: src/probe_modules/ in https://github.com/zmap/zmap

const ZMAP_UDP = new Set(["udp", "dns", "ntp", "upnp", "bacnet"]);
export function zmapRow(found: Found, all: Together, row: Row): void {
  const ip = parseIp(words(row.saddr) ?? "");
  const kind = words(row.classification)?.toLowerCase() ?? "";
  if (!ip) return found.note("badLines", 1, words(row.saddr));
  const failed = row.success === false || ["0", "false"].includes(words(row.success)?.toLowerCase() ?? "");
  // Something on the way answered, not the address itself.
  if (failed && kind !== "rst") return found.note("silent");
  const seen = time(row.timestamp_str) ?? time(row.timestamp_ts);
  const b = all.at("ip", ip.text, seen);
  if (!b) return;
  const number = port(row.sport);
  if (number === undefined) return found.note("noPorts");
  all.service(b, number, ZMAP_UDP.has(kind) ? "udp" : "tcp", { state: failed ? "closed" : "open", observedAt: seen });
}
