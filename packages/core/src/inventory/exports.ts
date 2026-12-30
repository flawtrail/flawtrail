import { parseIp } from "./address";
import { domainKey } from "./names";

// What assets can be downloaded as: tables, our own format, and lists that a scanner reads, with one target on each line.

export const EXPORT_FORMATS = ["csv", "services", "json", "addresses", "ports", "web", "names"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** An address where a port or a path comes after it: [2001:db8::24]. */
const beforeColon = (host: string) => (host.includes(":") ? `[${host}]` : host);
/** 10.42.16.24:443, or [2001:db8::24]:443. */
export const hostPort = (host: string, port: number): string => `${beforeColon(host)}:${port}`;

interface WebService {
  port: number;
  name: string;
  tls: boolean;
  /** The names that were asked for there. An empty one is the address itself. */
  hosts: readonly string[];
}
/** What scanners call something that speaks HTTP: http, https-alt, ssl/http. */
export const isWebName = (name: string): boolean => /^(?:ssl[/|])?https?\b/i.test(name);
/** Where a website is: under each name that answered, and under the address when nobody asked for a name. */
export function webAddresses(address: string, s: WebService): string[] {
  const secure = s.tls || /^(?:ssl[/|]|https)/i.test(s.name);
  const usual = s.port === (secure ? 443 : 80);
  const hosts = s.hosts.length ? s.hosts.map((h) => parseIp(h)?.text ?? domainKey(h) ?? address) : [address];
  return [...new Set(hosts)].filter((h) => !h.startsWith("*")).map((h) => `${secure ? "https" : "http"}://${beforeColon(h)}${usual ? "" : `:${s.port}`}`);
}

/** The names in it that a tool can look up, each once. *.aster.example is none. */
export const targetNames = (names: readonly string[]): string[] => [...new Set(names.flatMap((n) => domainKey(n) ?? []))].filter((n) => !n.startsWith("*"));
