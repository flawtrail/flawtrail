// IP addresses and networks. Each has a key: "4" and 8 hex digits, or "6" and 32.
// The order of the keys is the order of the addresses, so a network is everything
// between two of them, for the database too, and hex digits are steps of four bits,
// which is how a /16 opens into /20s and those into /24s.

export interface Ip {
  family: 4 | 6;
  /** As it is written: 10.42.16.24, 2001:db8::1. */
  text: string;
  key: string;
}
export interface Network {
  family: 4 | 6;
  /** 10.42.0.0/16 */
  text: string;
  prefix: number;
  first: string;
  last: string;
}

const BITS = { 4: 32, 6: 128 } as const;
const ONE = BigInt(1);
const hex = (n: number, width: number) => n.toString(16).padStart(width, "0");

function parseV4(text: string): string | null {
  const parts = text.split(".");
  // 010.0.0.1 is 8.0.0.1 for some programs and 10.0.0.1 for others.
  if (parts.length !== 4 || !parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) return null;
  return parts.map((p) => hex(Number(p), 2)).join("");
}

function parseV6(raw: string): string | null {
  let text = raw;
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (tail) {
    const v4 = parseV4(tail[2]!);
    if (!v4) return null;
    text = `${tail[1]}${v4.slice(0, 4)}:${v4.slice(4)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groups = (s: string) => (s === "" ? [] : s.split(":"));
  const [head, rest] = [groups(halves[0]!), halves.length === 2 ? groups(halves[1]!) : []];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (!all.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null;
  return all.map((g) => g.toLowerCase().padStart(4, "0")).join("");
}

/** The address for a key. */
export function ipText(key: string): string {
  const digits = key.slice(1);
  if (key.startsWith("4")) return (digits.match(/../g) ?? []).map((h) => parseInt(h, 16)).join(".");
  const groups = (digits.match(/.{4}/g) ?? []).map((g) => parseInt(g, 16).toString(16));
  // RFC 5952: the longest row of zeros is left out, the first when two are as long, and never a single one.
  let best = { at: -1, length: 1 };
  for (let i = 0; i < groups.length; i++) {
    let n = 0;
    while (groups[i + n] === "0") n++;
    if (n > best.length) best = { at: i, length: n };
    i += n;
  }
  if (best.at < 0) return groups.join(":");
  return `${groups.slice(0, best.at).join(":")}::${groups.slice(best.at + best.length).join(":")}`;
}

/** The longest way to write one, with brackets, a zone and a size. What is longer isn't looked at any closer. */
const LONGEST = 100;

/** An address, however it was written: with brackets, a zone, in capitals or as ::ffff:10.0.0.1. Null when it isn't one. */
export function parseIp(raw: string): Ip | null {
  const said = raw.trim();
  if (said.length > LONGEST) return null;
  const text = said.replace(/^\[(.*)\]$/, "$1").replace(/%[\w.-]+$/, "");
  const v4 = parseV4(text);
  if (v4) return { family: 4, text, key: `4${v4}` };
  if (!text.includes(":")) return null;
  const v6 = parseV6(text);
  if (!v6) return null;
  // The same address, for a program that only has room for the longer kind.
  const key = v6.startsWith("00000000000000000000ffff") ? `4${v6.slice(24)}` : `6${v6}`;
  return { family: key.startsWith("4") ? 4 : 6, text: ipText(key), key };
}

const toBits = (key: string) => BigInt(`0x${key.slice(1)}`);
const toKey = (family: 4 | 6, n: bigint) => `${family}${n.toString(16).padStart(BITS[family] / 4, "0")}`;

export function networkOf(key: string, prefix: number): Network {
  const family = key.startsWith("4") ? 4 : 6;
  const host = BigInt(BITS[family] - prefix);
  const first = (toBits(key) >> host) << host;
  const start = toKey(family, first);
  return { family, prefix, first: start, last: toKey(family, first + (ONE << host) - ONE), text: `${ipText(start)}/${prefix}` };
}

/** 10.42.0.0/16. What stands after the network's own bits doesn't count: 10.42.7.1/16 is the same one. A bare address isn't a network. */
export function parseNetwork(raw: string): Network | null {
  const said = raw.trim();
  const [, address, bits] = (said.length <= LONGEST && /^(.+?)\s*\/\s*(\d{1,3})$/.exec(said)) || [];
  const ip = address ? parseIp(address) : null;
  if (!ip) return null;
  // ::ffff:10.0.0.0/112 is written for the longer kind.
  const prefix = Number(bits) - (ip.family === 4 && address!.includes(":") ? 96 : 0);
  return prefix < 0 || prefix > BITS[ip.family] ? null : networkOf(ip.key, prefix);
}

export const inNetwork = (key: string, n: Pick<Network, "first" | "last">): boolean => key >= n.first && key <= n.last && key.length === n.first.length;
/** Whether a network is inside another one, or the same. */
export const within = (a: Pick<Network, "first" | "last">, b: Pick<Network, "first" | "last">): boolean => inNetwork(a.first, b) && inNetwork(a.last, b);

/** How many addresses it has. */
export const capacity = (n: Pick<Network, "family" | "prefix">): bigint => ONE << BigInt(BITS[n.family] - n.prefix);

/**
 * The size of the networks one opens into when nobody has said what is in it: the next
 * step of four bits down to a /24, and for IPv6 the sizes that are handed out. Null: small
 * enough to show its addresses.
 */
export function nextPrefix(n: Pick<Network, "family" | "prefix">): number | null {
  if (n.family === 4) return n.prefix >= 24 ? null : Math.min(24, (Math.floor(n.prefix / 4) + 1) * 4);
  return [32, 48, 56, 64].find((p) => p > n.prefix) ?? null;
}
/** How many characters of a key say which network of that size it is in. Only for sizes in steps of four bits. */
export const keyLength = (prefix: number): number => 1 + prefix / 4;
export const networkOfStart = (start: string, prefix: number): Network => networkOf(start.padEnd(start.startsWith("4") ? 9 : 33, "0"), prefix);

const PRIVATE = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16", "127.0.0.0/8", "fc00::/7", "fe80::/10", "::1/128"].map((n) => parseNetwork(n)!);
/** An address that means something else in every network: 10.0.0.1. The others are one and the same everywhere. */
export const isPrivate = (key: string): boolean => PRIVATE.some((n) => inNetwork(key, n));
