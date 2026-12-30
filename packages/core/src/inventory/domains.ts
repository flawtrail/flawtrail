import { getDomain } from "tldts";

/**
 * What somebody registered: aster.example for portal.aster.example, and shop.co.uk for www.shop.co.uk. A name that
 * is only used inside, such as db.aster.internal, is under its last two parts.
 */
export function registeredDomain(key: string): string {
  const bare = key.replace(/^\*\./, "");
  return getDomain(bare, { allowPrivateDomains: false, validateHostname: false }) ?? bare.split(".").slice(-2).join(".");
}
