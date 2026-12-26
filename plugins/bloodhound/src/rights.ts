import type { Kind } from "./directory.ts";

// The rights BloodHound knows, as one number per account and object: a large
// domain has a million entries, and most of them say the same.

const NAMES = [
  "GenericAll", "Owns", "WriteOwner", "WriteDacl", "GenericWrite", "AllExtendedRights", "ForceChangePassword", "AddMember", "AddSelf", "AddKeyCredentialLink",
  "WriteSPN", "WriteAccountRestrictions", "AddAllowedToAct", "ReadLAPSPassword", "SyncLAPSPassword", "ReadGMSAPassword", "WriteGPLink", "WriteAltSecurityIdentities", "WritePublicInformation",
  "GetChanges", "GetChangesAll", "ManageCA", "ManageCertificates", "Enroll", "WritePKIEnrollmentFlag", "WritePKINameFlag",
] as const;
export type Right = (typeof NAMES)[number];

/** By name. A right that isn't in here is one this plugin doesn't judge. */
export const RIGHTS: ReadonlyMap<unknown, number> = new Map(NAMES.map((n, i) => [n, 1 << i]));
/** Set when every entry came from an object above it, so that is where to change it. */
export const INHERITED = 1 << 30;

export const bits = (...names: Right[]) => names.reduce((b, n) => b | RIGHTS.get(n)!, 0);
export const namesOf = (rights: number): Right[] => NAMES.filter((_, i) => rights & (1 << i));
/** "GenericAll, WriteDacl (inherited)" */
export const describe = (rights: number, only = -1) => `${namesOf(rights & only).join(", ")}${rights & INHERITED ? " (inherited)" : ""}`;

/** Enough to take any object over: do anything with it, or give yourself the right to. */
const CONTROL = bits("GenericAll", "Owns", "WriteOwner", "WriteDacl", "GenericWrite");

/** What nobody should have over an object without being an administrator of it. */
export const DANGEROUS: Partial<Record<Kind, number>> = {
  user: CONTROL | bits("AllExtendedRights", "ForceChangePassword", "AddKeyCredentialLink", "WriteSPN", "WriteAccountRestrictions", "ReadGMSAPassword", "WriteAltSecurityIdentities", "WritePublicInformation"),
  group: CONTROL | bits("AllExtendedRights", "AddMember", "AddSelf"),
  computer: CONTROL | bits("AllExtendedRights", "AddKeyCredentialLink", "WriteSPN", "WriteAccountRestrictions", "AddAllowedToAct", "ReadLAPSPassword", "SyncLAPSPassword"),
  // GenericAll and AllExtendedRights over the domain are the finding about DCSync.
  domain: (CONTROL | bits("WriteGPLink")) & ~bits("GenericAll"),
  ou: CONTROL | bits("WriteGPLink"),
  container: CONTROL,
  gpo: CONTROL,
  ca: CONTROL,
  pki: CONTROL,
  // Templates have a finding of their own (ESC4).
};

/**
 * Rights that take an object over by themselves, for attack paths, the
 * easiest to explain first. Without the ones that only help someone who then
 * also has to crack a password.
 */
export const TAKEOVER: Partial<Record<Kind, Right[]>> = {
  user: ["GenericAll", "ForceChangePassword", "AllExtendedRights", "Owns", "WriteOwner", "WriteDacl", "GenericWrite", "AddKeyCredentialLink", "ReadGMSAPassword"],
  group: ["GenericAll", "AddMember", "AddSelf", "Owns", "WriteOwner", "WriteDacl", "GenericWrite"],
  computer: ["GenericAll", "ReadLAPSPassword", "Owns", "WriteOwner", "WriteDacl", "GenericWrite", "AddAllowedToAct", "WriteAccountRestrictions", "AddKeyCredentialLink"],
  domain: ["Owns", "WriteOwner", "WriteDacl"],
  ou: ["GenericAll", "Owns", "WriteOwner", "WriteDacl"],
  gpo: ["GenericAll", "Owns", "WriteOwner", "WriteDacl", "GenericWrite"],
};
