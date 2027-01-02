import { getDomain, parse } from "tldts";

/**
 * What somebody registered: aster.example for portal.aster.example, and shop.co.uk for www.shop.co.uk. A name that
 * is only used inside, such as db.aster.internal, is under its last two parts.
 */
export function registeredDomain(key: string): string {
  const bare = key.replace(/^\*\./, "");
  return getDomain(bare, { allowPrivateDomains: false, validateHostname: false }) ?? bare.split(".").slice(-2).join(".");
}

/** Whether this is a name that somebody registered on the internet, and not one under it, which can be internal. */
export function isRegistered(key: string): boolean {
  const { domain, isIcann } = parse(key, { allowPrivateDomains: false });
  return !!isIcann && domain === key;
}

/**
 * A name that a hosting company gives an address by counting: vps1040216.harbour.example, or static.14.113.0.203.harbour.example
 * for 203.0.113.14. The domain above it is the company's own, and says nothing about whose the address is.
 */
export function isCounted(name: string, address: string): boolean {
  const left = name.slice(0, -registeredDomain(name).length);
  if (/\d{6}/.test(left)) return true;
  const ip = /^\d+(?:\.\d+){3}$/.test(address) ? address.split(".") : null;
  if (!ip) return false;
  const numbers = `-${(left.match(/\d+/g) ?? []).map(Number).join("-")}-`;
  // Three parts of the address in a row are no accident. Many write it from behind.
  const parts = [ip, [...ip].reverse()].flatMap((o) => [o.slice(0, 3), o.slice(1)]);
  return parts.some((o) => numbers.includes(`-${o.join("-")}-`)) || left.includes(ip.map((o) => Number(o).toString(16).padStart(2, "0")).join(""));
}
