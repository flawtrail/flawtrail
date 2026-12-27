// Whether something in the activity log is about an address: "10.20.3.14" is in
// "10.20.3.0/24", and "api.shop.example" fits "*.shop.example". People write
// several in one field, with ports and paths, so each is reduced to its host.

// An address is its bits as text, 32 or 128 of them. What a network has in common is then
// the beginning, and a lower address sorts before a higher one.
type Net = { from: string; to: string };
type Target = { host: string } | Net;

const bits = (n: number, of: number) => n.toString(2).padStart(of, "0");
function ipv4(s: string): string | null {
  const parts = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(s) ? s.split(".").map(Number) : [];
  return parts.length === 4 && parts.every((p) => p <= 255) ? parts.map((p) => bits(p, 8)).join("") : null;
}
function ipv6(s: string): string | null {
  if (!s.includes(":") || !/^[0-9a-f:.]{2,45}$/i.test(s)) return null;
  // 192.0.2.1 at the end, as in ::ffff:192.0.2.1
  const tail = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  const four = tail && ipv4(tail[1]!);
  if (s.includes(".") && four === null) return null;
  const text = four == null ? s : `${s.slice(0, -tail![1]!.length)}${[four.slice(0, 16), four.slice(16)].map((x) => parseInt(x, 2).toString(16)).join(":")}`;
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const [a, b] = [halves[0] ? halves[0].split(":") : [], halves[1] ? halves[1].split(":") : []];
  const missing = 8 - a.length - b.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...a, ...Array<string>(missing).fill("0"), ...b];
  return groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? groups.map((g) => bits(parseInt(g, 16), 16)).join("") : null;
}
const FOUR_IN_SIX = "0".repeat(80) + "1".repeat(16);
function ip(s: string): string | null {
  const six = ipv6(s);
  // The same machine, whichever way it is written.
  return ipv4(s) ?? (six?.startsWith(FOUR_IN_SIX) ? six.slice(96) : six);
}

function targetIn(word: string): Target | null {
  let s = word.replace(/^["'(<[]+(?=[^\]]*$)|["')>,;]+$/g, "").toLowerCase();
  const url = /^[a-z][a-z0-9+.-]*:\/\//.exec(s);
  s = s.slice(url?.[0].length ?? 0).replace(/^[^\s/@]*@/, "");
  // After http:// the number is a path.
  const net = !url && /^([0-9a-f.:]+)\/(\d{1,3})$/.exec(s);
  if (net) {
    const base = ip(net[1]!);
    const size = Number(net[2]);
    if (base && size <= base.length) {
      const network = base.slice(0, size);
      return { from: network.padEnd(base.length, "0"), to: network.padEnd(base.length, "1") };
    }
  }
  s = s.replace(/[/?#].*$/, "");
  const range = /^(\d+\.\d+\.\d+\.)(\d+)-(?:\1)?(\d+)$/.exec(s);
  if (range) {
    const [from, to] = [ipv4(range[1]! + range[2]!), ipv4(range[1]! + range[3]!)];
    if (from !== null && to !== null && from <= to) return { from, to };
  }
  const bare = /^\[(.+)\](?::\d+)?$/.exec(s)?.[1] ?? (ip(s) ? s : s.replace(/:\d{1,5}$/, ""));
  const one = ip(bare);
  if (one) return { from: one, to: one };
  // A name without a dot can be a machine too, but not a word with odd letters in it.
  const host = bare.replace(/\.$/, "");
  return /^(?:\*\.)?[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/.test(host) && !/^[\d.]+$/.test(host) ? { host } : null;
}

/** The addresses in a field: "https://shop.example/login, 10.0.4.0/24". */
export const addressesIn = (text: string): Target[] => text.slice(0, 2000).split(/[\s,;|]+/).filter(Boolean).slice(0, 100).flatMap((w) => targetIn(w) ?? []);

const under = (host: string, wildcard: string) => wildcard.startsWith("*.") && (host.endsWith(wildcard.slice(1)) || host === wildcard.slice(2));
function fits(a: Target, b: Target): boolean {
  if ("host" in a || "host" in b) return "host" in a && "host" in b && (a.host === b.host || under(a.host, b.host) || under(b.host, a.host));
  return a.from.length === b.from.length && a.from <= b.to && b.from <= a.to;
}

/** Whether a field says one of these addresses, a network it is in, or one that is in it. */
export const isAbout = (field: string, asked: Target[]): boolean => addressesIn(field).some((t) => asked.some((a) => fits(t, a)));
