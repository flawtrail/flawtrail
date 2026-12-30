import type { InventoryAsset } from "@flawtrail/plugin-kit";
import { said, text, whole } from "../../shared/src/assets.ts";

// Who hosts an address and where, as ipapi.is has it. It is a register: it says nothing about whether the address is in
// use, or whether anybody can reach it, so none of this is ever about exposure.

export interface Answer {
  ip?: string;
  is_bogon?: boolean;
  is_mobile?: boolean;
  is_satellite?: boolean;
  is_datacenter?: boolean;
  is_tor?: boolean;
  is_proxy?: boolean;
  is_vpn?: boolean;
  datacenter?: { datacenter?: string; region?: string; city?: string } | null;
  company?: { name?: string; type?: string } | string | null;
  asn?: { asn?: number; org?: string; descr?: string } | string | null;
  location?: { country_code?: string; state?: string; city?: string } | null;
  /** Without a key it answers in fewer words, and these stand by themselves. */
  city?: string;
  region?: string;
  error?: string;
  error_code?: string;
}

/**
 * Both answers in the same words. The short one has "AS64496 Harbour Hosting" for the network, and the name of the country
 * without its code. A name isn't used: next to the NO that others give, Norway would look like a second country.
 */
function wordsOf(a: Answer) {
  const [, number, holder] = /^AS(\d+)\s*(.*)$/i.exec(typeof a.asn === "string" ? a.asn.trim() : "") ?? [];
  const asn = typeof a.asn === "object" ? a.asn : { asn: number ? Number(number) : undefined, org: holder };
  return {
    company: typeof a.company === "string" ? { name: a.company } : a.company,
    asn: { number: asn?.asn, holder: asn?.org || asn?.descr },
    country: a.location?.country_code?.toUpperCase(),
    state: a.location?.state || a.region,
    city: a.location?.city || a.city,
  };
}
type Words = ReturnType<typeof wordsOf>;

/** What it can fill in when an administrator gave the name a field here (README.md). */
const own = (a: Answer, w: Words): Record<string, unknown> => ({
  organisation: text(w.company?.name, 200),
  organisation_type: text(w.company && "type" in w.company ? w.company.type : undefined, 60),
  state: text(w.state, 100),
  city: text(w.city, 100),
  datacenter: a.is_datacenter,
  vpn: a.is_vpn,
  proxy: a.is_proxy,
  tor: a.is_tor,
  mobile: a.is_mobile,
  satellite: a.is_satellite,
});

/** null: it isn't an address on the internet, so there is nothing to say. */
export function readAnswer(address: string, a: Answer, wanted: readonly string[]): InventoryAsset | null {
  if (a.is_bogon) return null;
  const w = wordsOf(a);
  const hosting = said({
    provider: text(a.datacenter?.datacenter || w.company?.name || w.asn.holder, 200),
    region: text(a.datacenter?.region || w.city, 100),
    asn: whole(w.asn.number, 4_294_967_295),
    asnName: text(w.asn.holder, 200),
    country: text(w.country, 60),
  });
  const fields = said(Object.fromEntries(Object.entries(own(a, w)).filter(([name]) => wanted.includes(name))));
  if (!Object.keys(hosting).length && !Object.keys(fields).length) return null;
  return { type: "ip", value: address, seen: false, observedAt: new Date().toISOString(), hosting, ...(Object.keys(fields).length && { fields }) };
}
