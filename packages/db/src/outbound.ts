import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip } from "node:zlib";
import { outgoing } from "@flawtrail/telemetry";

// Requests to addresses people type in (webhooks, plugins), without letting
// them reach the network Flawtrail runs in. The host is resolved once, every address is
// checked, and the connection goes to exactly those addresses: a name that
// answers differently a moment later (DNS rebinding) changes nothing.

/** A refusal or failure in words that are safe to store and show. */
export class OutboundError extends Error {
  constructor(
    message: string,
    /** Trying again won't help until someone changes something. */
    readonly permanent = false,
  ) {
    super(message);
    this.name = "OutboundError";
  }
}

function blockList(type: "ipv4" | "ipv6", nets: string[]): BlockList {
  const list = new BlockList();
  for (const net of nets) {
    const [address, prefix] = net.split("/") as [string, string];
    list.addSubnet(address, Number(prefix), type);
  }
  return list;
}

const REFUSED_V4 = blockList("ipv4", [
  "0.0.0.0/8", // this network
  "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", // private
  "100.64.0.0/10", // carrier-grade NAT
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local, cloud metadata
  "168.63.129.16/32", // Azure's metadata and agent address, in public space
  "192.0.0.0/24", "192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "198.18.0.0/15", // special use, documentation, benchmarks
  "192.88.99.0/24", // 6to4 relay
  "224.0.0.0/4", "240.0.0.0/4", // multicast, reserved, broadcast
]);

// Public IPv6 is all in 2000::/3. Everything outside it is refused as a whole:
// loopback, link-local, unique local, multicast, and the ranges that carry an
// IPv4 address inside (mapped, compatible, NAT64).
const PUBLIC_V6 = blockList("ipv6", ["2000::/3"]);
const REFUSED_V6 = blockList("ipv6", [
  "2001::/23", // special use, Teredo among them
  "2001:db8::/32", "3fff::/20", // documentation
  "2002::/16", // 6to4: an IPv4 address inside
]);

/** Whether an IP address is on the public internet. Anything it can't read isn't. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !REFUSED_V4.check(address, "ipv4");
  // A zone (fe80::1%eth0) only means something on a local link.
  if (family === 6 && !address.includes("%")) return PUBLIC_V6.check(address, "ipv6") && !REFUSED_V6.check(address, "ipv6");
  return false;
}

const bare = (hostname: string) => hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
const portOf = (url: URL) => url.port || (url.protocol === "https:" ? "443" : "80");

/**
 * Whether the operator allows this internal host (WEBHOOK_ALLOWED_HOSTS): a
 * comma-separated list of exact hosts, or host:port to allow one port only.
 */
export function isAllowedHost(url: URL, allowed = process.env.WEBHOOK_ALLOWED_HOSTS ?? ""): boolean {
  return allowed.split(",").some((raw) => {
    const entry = /^(\[[^\]]+\]|[^:/[\]]+)(?::(\d+))?$/.exec(raw.trim());
    if (!entry) return false;
    // Through URL, so both sides are spelled the same way.
    const host = URL.parse(`http://${entry[1]}`)?.hostname;
    return !!host && bare(host) === bare(url.hostname) && (!entry[2] || entry[2] === portOf(url));
  });
}

/** Reads an address someone typed, or says what is wrong with it. Doesn't look the host up. */
export function parseOutboundUrl(raw: string, allowed?: string, setting?: string): URL {
  // URL also turns the odd spellings of an IPv4 address (127.1, 0x7f000001,
  // 2130706433, 0177.0.0.1) into the plain one.
  const url = URL.parse(raw.trim());
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) throw new OutboundError("Enter a full URL starting with https://.", true);
  if (url.username || url.password) throw new OutboundError("Leave user names and passwords out of the URL.", true);
  if (isAllowedHost(url, allowed)) return url;
  if (url.protocol === "http:") throw new OutboundError("The URL must start with https://.", true);
  if (isIP(bare(url.hostname)) && !isPublicAddress(bare(url.hostname))) throw refused(setting);
  return url;
}

const refused = (setting = "WEBHOOK_ALLOWED_HOSTS") => new OutboundError(`That host is on an internal network. An operator can allow it with ${setting}.`, true);

export type Resolve = (hostname: string) => Promise<LookupAddress[]>;
const systemResolve: Resolve = (hostname) =>
  new Promise((resolve, reject) => dnsLookup(hostname, { all: true, verbatim: true }, (e, found) => (e ? reject(e) : resolve(found))));

export interface OutboundOptions {
  /** Overrides WEBHOOK_ALLOWED_HOSTS. */
  allowed?: string;
  /** The environment variable `allowed` comes from, to name in a refusal. */
  setting?: string;
  resolve?: Resolve;
}

/** The addresses to connect to. Refused when any one of them is internal. */
export async function resolveOutbound(url: URL, o: OutboundOptions = {}): Promise<LookupAddress[]> {
  const host = bare(url.hostname);
  const family = isIP(host);
  const found = family ? [{ address: host, family }] : await (o.resolve ?? systemResolve)(host).catch(() => []);
  if (!found.length) throw new OutboundError("The host couldn't be found.");
  if (!isAllowedHost(url, o.allowed) && !found.every((a) => isPublicAddress(a.address))) throw refused(o.setting);
  return found;
}

function failure(e: unknown, timeoutMs: number): OutboundError {
  if (e instanceof OutboundError) return e;
  const { name, code = "" } = e as { name?: string; code?: string };
  if (name === "TimeoutError" || name === "AbortError") return new OutboundError(`No answer within ${timeoutMs / 1000} seconds.`);
  if (code === "ECONNREFUSED") return new OutboundError("The connection was refused.");
  if (/CERT|SELF_SIGNED|UNABLE_TO|ALTNAME/.test(code)) return new OutboundError(`The host's certificate isn't valid (${code}).`);
  // Only the code: a message can name internal addresses.
  return new OutboundError(`The connection failed${code ? ` (${code})` : ""}.`);
}

interface RequestOptions extends OutboundOptions {
  method: string;
  headers: Record<string, string>;
  body: string | Uint8Array | null;
  timeoutMs: number;
  /** Gives up as soon as nobody waits for the answer any more. */
  signal?: AbortSignal;
}

/** Connects to a checked address and hands the answer to `read`. Redirects aren't followed. */
async function send<T extends { status: number }>(raw: string, o: RequestOptions, read: (response: IncomingMessage) => Promise<T> | T): Promise<T> {
  const url = parseOutboundUrl(raw, o.allowed, o.setting);
  return outgoing(o.method, url, () => connect(url, o, read));
}

async function connect<T>(url: URL, o: RequestOptions, read: (response: IncomingMessage) => Promise<T> | T): Promise<T> {
  const signal = AbortSignal.any([AbortSignal.timeout(o.timeoutMs), ...(o.signal ? [o.signal] : [])]);
  const timedOut = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  // Handled here too: when the request itself wins the race, nobody waits for this one.
  timedOut.catch(() => undefined);
  try {
    signal.throwIfAborted();
    const addresses = await Promise.race([resolveOutbound(url, o), timedOut]);
    const checked: LookupFunction = (_host, options, done) => (options.all ? done(null, addresses) : done(null, addresses[0]!.address, addresses[0]!.family));
    return await new Promise<T>((resolve, reject) => {
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
        method: o.method,
        headers: { ...o.headers, ...(o.body !== null && { "content-length": Buffer.byteLength(o.body) }) },
        lookup: checked,
        // A connection of its own, never one opened earlier for the same name
        // or a proxy from the environment.
        agent: false,
        signal,
      });
      request.on("response", (response) => {
        Promise.resolve(read(response)).then(resolve, reject);
      });
      request.on("error", reject);
      request.end(o.body ?? undefined);
    });
  } catch (e) {
    throw failure(e, o.timeoutMs);
  }
}

/**
 * POST and return the answer's status code. The answer's body is never read:
 * the connection closes after the headers.
 */
export async function postOutbound(raw: string, o: Omit<RequestOptions, "method" | "body"> & { body: string }): Promise<number> {
  const { status } = await send(raw, { ...o, method: "POST" }, (response) => {
    response.on("error", () => undefined);
    response.destroy();
    return { status: response.statusCode ?? 0 };
  });
  return status;
}

export interface OutboundResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** Any request, with at most `maxBytes` of its answer. Compressed answers are unpacked within the same limit. */
export function requestOutbound(raw: string, o: RequestOptions & { maxBytes: number }): Promise<OutboundResponse> {
  const tooLarge = () => new OutboundError(`The answer is larger than ${Math.round(o.maxBytes / 1024 / 1024)} MB.`, true);
  return send(raw, { ...o, headers: { "accept-encoding": "gzip, br", ...o.headers } }, async (response) => {
    const packed = response.headers["content-encoding"]?.trim().toLowerCase();
    const unpack = packed === "gzip" || packed === "x-gzip" ? createGunzip() : packed === "br" ? createBrotliDecompress() : null;
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      const source: AsyncIterable<Buffer> = unpack ? response.pipe(unpack) : response;
      if (unpack) response.on("error", (e) => unpack.destroy(e));
      for await (const chunk of source) {
        size += chunk.length;
        if (size > o.maxBytes) throw tooLarge();
        chunks.push(chunk);
      }
    } finally {
      response.destroy();
    }
    const headers = Object.fromEntries(Object.entries(response.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? v.join(", ") : v]])));
    return { status: response.statusCode ?? 0, headers, body: Buffer.concat(chunks) };
  });
}
