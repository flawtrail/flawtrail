import type { InventoryCertificate, InventorySoftware } from "@flawtrail/plugin-kit";

// For the plugins that bring assets in: what others wrote, in the lengths and the words that the inventory takes. One value
// that is too long would keep the whole asset out, so nothing goes in without having been here.

/** Text of at most so many characters, or undefined when there is none. */
export function text(value: unknown, longest: number): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const s = String(value).trim().slice(0, longest).toWellFormed();
  return s || undefined;
}
export const whole = (value: unknown, most = Number.MAX_SAFE_INTEGER): number | undefined => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= most ? value : undefined);
/** A list of anything, whatever was sent. */
export const list = <T>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value.filter((v) => v !== null && v !== undefined) : []);

type Said<T> = { [K in keyof T]: Exclude<T[K], undefined> };
/** Without what the source didn't say. An empty one would read as "there is none". */
export const said = <T extends object>(o: T): Said<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))) as Said<T>;

/** A name that DNS can know, in small letters: no addresses, and no *.example.com, which leads nowhere. */
export function dnsName(value: unknown): string | undefined {
  const name = text(value, 254)?.toLowerCase().replace(/\.$/, "");
  return name && name.length <= 253 && /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(name) ? name : undefined;
}
export const dnsNames = (values: unknown[], most = 200): string[] => [...new Set(values.flatMap((v) => dnsName(v) ?? []))].slice(0, most);

/** 2026-06-04T14:08:21Z, from that, from 2026-06-04T14:08:21.123456 without a zone (it is UTC) and from 20260604140821Z. */
export function moment(value: unknown): string | undefined {
  const s = text(value, 40)?.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z").replace(" ", "T");
  if (!s || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:?\d\d)?)?$/.test(s)) return undefined;
  const zoned = s.includes("T") && !/(?:Z|[+-]\d\d:?\d\d)$/.test(s) ? `${s}Z` : s;
  return Number.isNaN(Date.parse(zoned.replace(/(\.\d{3})\d+/, "$1"))) ? undefined : zoned;
}
export const newest = (times: (string | undefined)[]): string | undefined => times.reduce((a, b) => (!a || (b && Date.parse(b) > Date.parse(a)) ? b : a), undefined);

/** tlsv1_3, TLSv1.3 and TLS1.3 are "TLS 1.3". */
export function tlsName(value: unknown): string | undefined {
  const [, kind, major, minor] = /^(tls|ssl)v?(\d)(?:[._](\d))?$/i.exec(text(value, 40) ?? "") ?? [];
  return kind && `${kind.toUpperCase()} ${major}${minor ? `.${minor}` : major === "1" ? ".0" : ""}`;
}
/** HTTP/1.1, and HTTP/2 for what some write as HTTP/2.0. */
export const httpName = (value: unknown) => text(value, 40)?.toUpperCase().replace(/^HTTP\/([23])\.0$/, "HTTP/$1");

/** What a CPE 2.3 name says: cpe:2.3:a:nginx:nginx:1.27.4:… */
export function fromCpe(cpe: unknown): InventorySoftware | undefined {
  const name = text(cpe, 300);
  const [start, version2, part, ...rest] = (name ?? "").split(/(?<!\\):/);
  if (!name || start !== "cpe" || version2 !== "2.3" || !part) return undefined;
  const word = (s: string | undefined) => (s && s !== "*" && s !== "-" ? text(s.replaceAll("\\", "").replaceAll("_", " "), 100) : undefined);
  return said({ cpe: name, part: text(part, 20), vendor: word(rest[0]), product: word(rest[1]), version: word(rest[2]) });
}

/** A certificate, when its fingerprint can be read: it is known by that. */
export function certificate(sha256: unknown, c: Omit<InventoryCertificate, "sha256">): InventoryCertificate | undefined {
  const print = text(sha256, 200)?.replaceAll(":", "").toLowerCase();
  return print && /^[0-9a-f]{64}$/.test(print) ? { sha256: print, ...said(c) } : undefined;
}

/** One JSON text, or one on each line. */
export function documents(file: string): unknown[] {
  const all = file.replace(/^\uFEFF/, "");
  try {
    return [JSON.parse(all)];
  } catch {
    return all.split(/\r?\n/).flatMap((l) => {
      if (!l.trim()) return [];
      try {
        return [JSON.parse(l) as unknown];
      } catch {
        return [];
      }
    });
  }
}
