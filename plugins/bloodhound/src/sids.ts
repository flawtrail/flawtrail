// Accounts and groups that every domain has are known by the end of their id,
// whatever they are called there. BloodHound puts the domain in front of the
// ones without a domain of their own: NORDLYS.EXAMPLE-S-1-5-11.

/** Groups that everyone, or everyone with an account, is in. */
const EVERYBODY = /(?:^|-)S-1-(?:1-0|5-7|5-11|5-32-54[56])$|^S-1-5-21-[\d-]+-51[345]$/;

/**
 * Groups that control the domain, or can take control of it, with the accounts
 * every domain has for that. 517 (Cert Publishers) is where the servers are
 * that can issue a certificate in anyone's name. The end -544 without the rest
 * is the Administrators group of one machine: it only turns up on certificate
 * authorities.
 */
const PRIVILEGED = /^S-1-5-21-[\d-]+-(?:498|500|502|512|516|517|518|519|521|526|527)$|(?:^|-)S-1-5-(?:9|18|32-(?:548|549|550|551))$|-544$/;

/** Not someone: the owner of whatever it is, the object itself, and services of one machine. */
const NOBODY = /(?:^|-)S-1-(?:3-\d+|5-10|5-19|5-20)$/;

/** Domain Admins, Enterprise Admins and Administrators: whoever is in one of these has won. */
const SUMMIT = /^S-1-5-21-[\d-]+-51[29]$|(?:^|-)S-1-5-32-544$/;

export const isEverybodyId = (id: string) => EVERYBODY.test(id);
export const isPrivilegedId = (id: string) => PRIVILEGED.test(id);
export const isNobodyId = (id: string) => NOBODY.test(id);
export const isSummitId = (id: string) => SUMMIT.test(id);
export const isKrbtgtId = (id: string) => /^S-1-5-21-[\d-]+-502$/.test(id);

/** Everyone who can sign in is in one of these: whoever a right is for, they are covered. */
export const coversEveryone = (id: string) => /(?:^|-)S-1-(?:1-0|5-11|5-32-545)$/.test(id);
export const isDomainUsersId = (id: string) => /^S-1-5-21-[\d-]+-513$/.test(id);

/** "S-1-5-21-1-2-3" of "S-1-5-21-1-2-3-1105", or "". */
export const domainSidOf = (id: string) => (id.startsWith("S-1-5-21-") ? id.slice(0, id.lastIndexOf("-")) : "");

const NAMES: [RegExp, string][] = [
  [/(?:^|-)S-1-1-0$/, "EVERYONE"],
  [/(?:^|-)S-1-5-7$/, "ANONYMOUS LOGON"],
  [/(?:^|-)S-1-5-9$/, "ENTERPRISE DOMAIN CONTROLLERS"],
  [/(?:^|-)S-1-5-11$/, "AUTHENTICATED USERS"],
  [/(?:^|-)S-1-5-32-544$/, "ADMINISTRATORS"],
  [/(?:^|-)S-1-5-32-545$/, "USERS"],
  [/(?:^|-)S-1-5-32-546$/, "GUESTS"],
  [/^S-1-5-21-[\d-]+-500$/, "ADMINISTRATOR"],
  [/^S-1-5-21-[\d-]+-502$/, "KRBTGT"],
  [/^S-1-5-21-[\d-]+-512$/, "DOMAIN ADMINS"],
  [/^S-1-5-21-[\d-]+-513$/, "DOMAIN USERS"],
  [/^S-1-5-21-[\d-]+-514$/, "DOMAIN GUESTS"],
  [/^S-1-5-21-[\d-]+-515$/, "DOMAIN COMPUTERS"],
  [/^S-1-5-21-[\d-]+-516$/, "DOMAIN CONTROLLERS"],
  [/^S-1-5-21-[\d-]+-518$/, "SCHEMA ADMINS"],
  [/^S-1-5-21-[\d-]+-519$/, "ENTERPRISE ADMINS"],
];
/** The usual name of an account every domain has, for when the files don't name it. */
export const wellKnownName = (id: string) => NAMES.find(([end]) => end.test(id))?.[1] ?? "";
