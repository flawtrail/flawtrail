import { parseIp } from "../address";
import { domainKey, isDomain } from "../names";
import { INVENTORY_LIMITS, instant, type AssetReport } from "../report";
import type { AssetType } from "../words";
import type { Found } from "./types";

// What the readers share: values from a stranger's file in the size and form a report has, and one asset out of many
// lines about it.

export type Service = NonNullable<AssetReport["services"]>[number];
export type Endpoint = NonNullable<Service["endpoints"]>[number];
export type Row = Record<string, unknown>;

export const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
export const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);

/** A text that fits. Undefined for an empty one, and for what isn't text. */
export function words(v: unknown, max = 200): string | undefined {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
  return s ? s.slice(0, max) : undefined;
}
/** A line of a list without what somebody wrote after # or //. */
export const withoutRemark = (line: string): string => line.replace(/(?:^|\s)(?:#|\/\/)[\s\S]*$/, "").trim();
export const texts = (v: unknown, most: number, max = 200): string[] => [...new Set(listOf(v).flatMap((x) => words(x, max) ?? []))].slice(0, most);

/** A whole number from 0 to `max`. "443" is one too, and 1e3 or -1 aren't. */
export function whole(v: unknown, max = Number.MAX_SAFE_INTEGER): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,16}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= max ? n : undefined;
}
export const port = (v: unknown): number | undefined => whole(v, 65535);
export const transport = (v: unknown): "tcp" | "udp" | "sctp" | undefined => {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  return t === "tcp" || t === "udp" || t === "sctp" ? t : undefined;
};

/** A time as a report has it: from seconds since 1970, or from a text that says which moment it means. */
export function time(v: unknown): string | undefined {
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,10}(?:\.\d+)?$/.test(v.trim()))) {
    const ms = Number(v) * 1000;
    return ms > 0 && ms < 253_402_300_800_000 ? new Date(ms).toISOString().replace(".000Z", "Z") : undefined;
  }
  const s = typeof v === "string" ? v.trim().replace(/^(\d{4}-\d{2}-\d{2})(?: (?=\d{2}:)|$)/, (_, date: string) => `${date}T`).replace(/T$/, "T00:00Z") : "";
  // Without a zone it is what the scanners mean: UTC.
  const zoned = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/.test(s) ? `${s}Z` : s;
  return zoned && instant.safeParse(zoned).success ? zoned : undefined;
}
export const latest = (a: string | undefined, b: string | undefined): string | undefined => (!a || (b && Date.parse(b) > Date.parse(a)) ? b : a);

/** What an address, a name or a URL is about. */
export interface Place {
  type: "ip" | "domain" | "host";
  value: string;
  port?: number;
  tls?: boolean;
  path?: string;
}
/** 10.42.1.5, [2001:db8::5]:443, portal.aster.example:8443, https://portal.aster.example/login. Null when it is none of them. */
export function placeOf(raw: string): Place | null {
  let text = raw.trim();
  if (!text || text.length > 2000) return null;
  let tls: boolean | undefined;
  let path: string | undefined;
  let usual: number | undefined;
  const [, scheme, rest] = /^([a-z][a-z0-9+.-]{0,20}):\/\/(.*)$/is.exec(text) ?? [];
  if (scheme) {
    const s = scheme.toLowerCase();
    [tls, usual] = s === "https" || s === "wss" ? [true, 443] : s === "http" || s === "ws" ? [false, 80] : [undefined, undefined];
    const end = rest!.search(/[/?#]/);
    path = end < 0 ? "/" : rest!.slice(end).replace(/#.*$/s, "").replace(/^\?/, "/?") || "/";
    text = (end < 0 ? rest! : rest!.slice(0, end)).replace(/^.*@/s, "");
  }
  let at: string | undefined;
  if (!parseIp(text)) {
    const [, host, number] = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(text) ?? [];
    if (host) [text, at] = [host, number];
  }
  const number = at === undefined ? usual : port(at);
  if (at !== undefined && number === undefined) return null;
  const more = { ...(number !== undefined && { port: number }), ...(tls !== undefined && { tls }), ...(path !== undefined && { path }) };
  const ip = parseIp(text);
  if (ip) return { type: "ip", value: ip.text, ...more };
  const name = domainKey(text);
  return name ? { type: isDomain(name) ? "domain" : "host", value: name, ...more } : null;
}

/** An asset that many lines are about. */
export interface Building {
  asset: AssetReport;
  services: Map<string, Service>;
  names: Set<string>;
  /** The lines themselves, for what we have no place for. */
  rows: unknown[];
}

/** One asset for each address and name, however many lines there are about it and in whatever order. */
export class Together {
  private readonly all = new Map<string, Building>();
  constructor(
    private readonly found: Found,
    private readonly o: { scanned?: string; format?: string } = {},
  ) {}

  /** Null: there are more than fit. The same private address can be in more than one network. */
  at(type: AssetType, value: string, seen?: string, network?: string): Building | null {
    const key = `${type} ${value} ${network ?? ""}`;
    let b = this.all.get(key);
    if (!b) {
      if (this.all.size >= this.found.most) {
        this.found.full = true;
        return null;
      }
      b = { asset: { type, value }, services: new Map(), names: new Set(), rows: [] };
      this.all.set(key, b);
    }
    const observedAt = latest(b.asset.observedAt, seen);
    if (observedAt) b.asset.observedAt = observedAt;
    return b;
  }

  /** What is known of a port, with what this line adds. A later line with nothing to say about something leaves it. */
  service(b: Building, port: number, transport: "tcp" | "udp" | "sctp", more: Partial<Service> = {}): Service {
    const key = `${port}/${transport}`;
    const old = b.services.get(key);
    const said = Object.fromEntries(Object.entries(more).filter(([, v]) => v !== undefined));
    // Open once is open, also when a later packet was answered differently.
    const state = old?.state === "open" ? "open" : (more.state ?? old?.state ?? "open");
    const observedAt = latest(old?.observedAt, more.observedAt);
    const service: Service = { port, transport, ...old, ...said, state, ...(observedAt && { observedAt }) };
    if (old || b.services.size < INVENTORY_LIMITS.services) b.services.set(key, service);
    return service;
  }

  /** Puts them all where the reader's assets go. */
  done(): void {
    for (const [key, { asset, services, names, rows }] of this.all) {
      // Not all of them twice at the same time.
      this.all.delete(key);
      this.found.add({
        ...asset,
        ...(names.size && { names: [...names].slice(0, INVENTORY_LIMITS.names) }),
        ...(services.size && { services: [...services.values()] }),
        // Only where a port was open at all: an address that is only named says nothing about its ports.
        ...(this.o.scanned && asset.type === "ip" && services.size && { scanned: { tcp: this.o.scanned } }),
        ...(rows.length && { record: { format: this.o.format ?? "", data: rows.length === 1 ? rows[0] : rows } }),
      } satisfies AssetReport);
    }
    this.all.clear();
  }
}
