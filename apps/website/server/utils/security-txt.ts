import { SITE } from "../../site";

/** How to tell us about a security vulnerability, as tools look for it (RFC 9116). It has to say when to ask again, within a year. */
export function securityTxt(now = new Date()) {
  const expires = new Date(now);
  expires.setUTCMonth(expires.getUTCMonth() + 11);
  return [
    `Contact: ${SITE.repository}/security/advisories/new`,
    `Contact: mailto:${SITE.mail}`,
    `Expires: ${expires.toISOString().replace(/\.\d+/, "")}`,
    "Preferred-Languages: en, no",
    ...(SITE.url ? [`Canonical: ${SITE.url}/.well-known/security.txt`, `Policy: ${SITE.url}/docs/security`] : []),
    "",
  ].join("\n");
}
