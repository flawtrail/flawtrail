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
