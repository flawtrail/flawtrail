// Where something in the shared inbox may belong. A report names hosts and
// addresses; systems have an address and engagements a scope. This compares
// the two, so whoever sorts the inbox starts with a good guess. Only a guess:
// a person decides.

export interface Place {
  id: string;
  /** Addresses that are part of it: a URL, a host, *.example.com, an IP address or a range like 10.0.0.0/24. */
  targets: string[];
  /** What people call it. Counts when the report says it as a word of its own. */
  names: string[];
}

export interface PlaceMatch {
  id: string;
  /** What pointed here, as the report wrote it. */
  because: string;
}

const HOST = /(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\s/@]*@)?((?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?(\/\d{1,2}(?!\S))?/i;
/** More than anyone writes on a line, and little enough to search quickly. */
const LINE_MAX = 500;

/** The host or address range in "GET https://api.example.com/v2 (staging)", or null. */
function hostIn(line: string): { host: string; bits: number | null } | null {
  const m = HOST.exec(line.slice(0, LINE_MAX));
  if (!m) return null;
  const host = m[1]!.toLowerCase();
  const number = ipNumber(host);
  if (/^[\d.]+$/.test(host) && number === null) return null;
  const bits = m[2] && number !== null ? Number(m[2].slice(1)) : null;
  return { host, bits: bits !== null && bits <= 32 ? bits : null };
}

function ipNumber(host: string): number | null {
  const parts = host.split(".").map(Number);
  return parts.length === 4 && parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 255) ? parts.reduce((n, p) => n * 256 + p, 0) : null;
}

/** How well an address fits a target: 3 the same host, 2 in its range or wildcard, 1 a host below it, 0 not at all. */
function fit(host: string, target: { host: string; bits: number | null }): number {
  if (target.host.startsWith("*.")) return host.endsWith(target.host.slice(1)) ? 2 : 0;
  if (host === target.host) return 3;
  if (target.bits !== null) {
    const [a, b] = [ipNumber(host), ipNumber(target.host)];
    const size = 2 ** (32 - target.bits);
    return a !== null && b !== null && Math.floor(a / size) === Math.floor(b / size) ? 2 : 0;
  }
  return ipNumber(host) === null && host.endsWith(`.${target.host}`) ? 1 : 0;
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The places a report points at, best first. Places that fit equally well keep their order. */
export function matchPlaces(report: { affected: string[]; words: string }, places: Place[]): PlaceMatch[] {
  const hosts = [...report.affected, ...report.words.split(/\s+/)].flatMap((line) => {
    const found = hostIn(line);
    return found && !found.host.startsWith("*.") ? [found.host] : [];
  });
  const seen = [...new Set(hosts)].slice(0, 200);
  const scored = places.map((place) => {
    let best = { score: 0, because: "" };
    const better = (score: number, because: string) => score > best.score && (best = { score, because });
    for (const target of place.targets.flatMap((t) => hostIn(t) ?? [])) for (const host of seen) better(fit(host, target), host);
    // Two letters are too often something else.
    for (const name of place.names) if (name.length > 2 && new RegExp(`(?<![\\p{L}\\p{N}-])${escaped(name)}(?![\\p{L}\\p{N}-])`, /^[A-Z0-9-]+$/.test(name) ? "u" : "iu").test(report.words)) better(2.5, name);
    return { id: place.id, ...best };
  });
  return scored
    .filter((m) => m.score)
    .sort((a, b) => b.score - a.score)
    .map(({ id, because }) => ({ id, because }));
}
