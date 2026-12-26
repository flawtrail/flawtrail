import type { Severity } from "./issues.ts";
import type { Rule } from "./texts.ts";
import { pair } from "./text.ts";

// What leads from one object to the next, under BloodHound's own names. Each
// has a sentence for an attack path, and most have a weakness behind them.
// Both ways of reading BloodHound use this: the files of a collector, and a
// graph that someone exported.

export interface Node {
  /** SVC-SQL@NORDLYS.EXAMPLE */
  name: string;
  /** user, group, computer, domain, ou, gpo, … */
  kind: string;
  domain: string;
  everybody: boolean;
  privileged: boolean;
}
export interface Edge {
  kind: string;
  from: Node;
  to: Node;
}
interface Meaning {
  title: (from: string, to: string) => string;
  /** `kind` is what the right is over: a user, a group … */
  text: (from: string, to: string, kind: string) => string;
}

/** What full control is good for, by what it is over. */
function takeover(to: string, kind: string): string {
  switch (kind) {
    case "user":
      return `Whoever has it can set a new password for ${to}, or add a key to sign in with that leaves the password as it is.`;
    case "computer":
      return `Whoever has it can make themselves administrator of ${to}.`;
    case "group":
      return `Whoever has it can add any account to ${to}, and then has the rights of its members.`;
    case "domain":
      return `Whoever has it can copy the password hashes of all accounts in ${to}.`;
    case "gpo":
      return `Whoever has it can change what the policy does on every computer it applies to, and run programs there.`;
    case "ou":
    case "container":
      return `Whoever has it can give themselves the same right over everything in ${to}.`;
    default:
      return `Whoever has it can do anything with ${to}.`;
  }
}
const control = (what: string): Meaning["text"] => (_from, to, kind) => `${what} ${takeover(to, kind)}`;
const certificate: Meaning["title"] = (from, to) => `${from} can get a certificate in the name of an administrator, and take over ${to}`;

const MEANINGS: Record<string, Meaning> = {
  MemberOf: { title: (a, b) => `${a} is a member of ${b}`, text: () => "Members have every right of the group." },
  DCSync: { title: (a, b) => `${a} can copy all password hashes of ${b}`, text: () => "It may ask a domain controller for the secrets of every account, as domain controllers do among themselves (DCSync). With the hash of an administrator or of krbtgt, nothing in the domain is out of reach." },
  GenericAll: { title: (a, b) => `${a} has full control of ${b}`, text: control("The right is GenericAll.") },
  ForceChangePassword: { title: (a, b) => `${a} can reset the password of ${b}`, text: (_, b) => `The right sets a new password without knowing the old one. Whoever uses it can sign in as ${b} at once. The person or service behind the account notices, because their own password stops working.` },
  AddMember: { title: (a, b) => `${a} can add members to ${b}`, text: () => "It can add itself or any other account, which then has every right of the group." },
  AddSelf: { title: (a, b) => `${a} can add itself to ${b}`, text: () => "It then has every right of the group." },
  ReadLAPSPassword: { title: (a, b) => `${a} can read the local administrator password of ${b}`, text: (_, b) => `LAPS keeps the password in the directory. Whoever may read it can sign in as administrator on ${b}.` },
  SyncLAPSPassword: { title: (a, b) => `${a} can read the local administrator password of ${b}`, text: (_, b) => `It may copy the password that LAPS keeps in the directory, and sign in as administrator on ${b} with it.` },
  ReadGMSAPassword: { title: (a, b) => `${a} can read the password of ${b}`, text: (_, b) => `${b} is a group managed service account. Its password is in the directory, for the machines that run the service. Whoever may read it can sign in as ${b}.` },
  Owns: { title: (a, b) => `${a} owns ${b}`, text: control("The owner of an object can always give itself full control of it.") },
  OwnsLimitedRights: { title: (a, b) => `${a} owns ${b}`, text: () => "The rights of owners are limited here. BloodHound found that what is left is enough to use it." },
  WriteOwner: { title: (a, b) => `${a} can make itself the owner of ${b}`, text: control("The owner of an object can give itself full control of it.") },
  WriteOwnerLimitedRights: { title: (a, b) => `${a} can make itself the owner of ${b}`, text: () => "The rights of owners are limited here. BloodHound found that what is left is enough to use it." },
  WriteDacl: { title: (a, b) => `${a} can change the rights on ${b}`, text: control("It can give itself full control.") },
  GenericWrite: { title: (a, b) => `${a} can change ${b}`, text: (_, b, kind) => (kind === "user" ? `The right is GenericWrite. Whoever has it can add a key to sign in as ${b}, which leaves the password as it is.` : kind === "group" || kind === "gpo" || kind === "computer" ? `The right is GenericWrite. ${takeover(b, kind)}` : `The right is GenericWrite, which is enough to change every setting of ${b}.`) },
  AllExtendedRights: { title: (a, b) => `${a} has all special rights over ${b}`, text: (_, b, kind) => (kind === "user" ? `One of them is to set a new password for ${b} without knowing the old one.` : kind === "domain" ? "Among them are the ones to copy the password hashes of all accounts." : kind === "computer" ? `One of them is to read the local administrator password of ${b}, if LAPS keeps it in the directory.` : "The right is AllExtendedRights.") },
  AddKeyCredentialLink: { title: (a, b) => `${a} can add a key to ${b}`, text: (_, b) => `With a key of their own (a shadow credential), someone can sign in as ${b} without its password and without changing it.` },
  AddAllowedToAct: { title: (a, b) => `${a} can decide who acts as other users on ${b}`, text: (_, b) => `It can enter an account it controls, and then sign in to ${b} in the name of an administrator (resource-based delegation).` },
  WriteAccountRestrictions: { title: (a, b) => `${a} can change the account settings of ${b}`, text: (_, b, kind) => (kind === "computer" ? `Among them is who may act as other users on ${b}. An account it controls can then sign in there in the name of an administrator.` : "Among them is the setting that lets its password be guessed offline.") },
  WriteSPN: { title: (a, b) => `${a} can make ${b} a service account`, text: () => "Everyone can then ask for a ticket to that service, and guess the password offline from it (Kerberoasting)." },
  WriteGPLink: { title: (a, b) => `${a} can link group policies to ${b}`, text: () => "A policy of their own then applies to everything in there." },
  WriteAltSecurityIdentities: { title: (a, b) => `${a} can link a certificate to ${b}`, text: (_, b) => `With that certificate someone can sign in as ${b}.` },
  WritePublicInformation: { title: (a, b) => `${a} can change the public details of ${b}`, text: (_, b) => `Among them is which certificates belong to the account. With one of their own, someone can sign in as ${b}.` },
  ManageCA: { title: (a, b) => `${a} manages the certification authority ${b}`, text: () => "It can change the settings of the certification authority, and approve its own requests for certificates." },
  ManageCertificates: { title: (a, b) => `${a} can approve certificates on ${b}`, text: () => "It gets past the approval that protects some templates." },

  AdminTo: { title: (a, b) => `${a} is administrator on ${b}`, text: () => "An administrator can read everything on the computer, also the passwords and tickets of everyone who is signed in there." },
  HasSession: { title: (a, b) => `${b} is signed in to ${a}`, text: (a, b) => `The session was there when the data was collected. Whoever controls ${a} can take a password hash or a ticket from its memory, and act as ${b}.` },
  CanRDP: { title: (a, b) => `${a} can sign in to ${b} with Remote Desktop`, text: () => "It gets a desktop there, with ordinary rights. The next step takes a weakness on the computer itself." },
  CanPSRemote: { title: (a, b) => `${a} can run commands on ${b} with PowerShell`, text: () => "Access over WinRM gives a command line there, with ordinary rights. The next step takes a weakness on the computer itself." },
  ExecuteDCOM: { title: (a, b) => `${a} can start programs on ${b} over DCOM`, text: () => "Whether that gives control depends on the programs that are installed there." },
  SQLAdmin: { title: (a, b) => `${a} is administrator of the SQL Server on ${b}`, text: () => "An administrator of the database can run commands on the computer, with the rights of the service." },
  AllowedToDelegate: { title: (a, b) => `${a} may act as other users on ${b}`, text: (_, b) => `Constrained delegation lets it ask for a ticket to ${b} in the name of almost any user, an administrator for example.` },
  AllowedToAct: { title: (a, b) => `${a} may act as other users on ${b}`, text: (_, b) => `Resource-based delegation lets it ask for a ticket to ${b} in the name of almost any user, an administrator for example.` },
  CoerceToTGT: { title: (a, b) => `${a} keeps the tickets of everyone who connects, a domain controller of ${b} too`, text: () => "It is trusted for delegation to any service. A domain controller can be made to connect to it, and the ticket it brings along is enough to copy all password hashes." },
  HasSIDHistory: { title: (a, b) => `${a} has the rights of ${b} through its SID history`, text: () => "Windows treats it as if it were that account or a member of that group." },
  DumpSMSAPassword: { title: (a, b) => `The password of ${b} is stored on ${a}`, text: (_, b) => `${b} is a managed service account of that computer. An administrator there can read its password.` },
  DCFor: { title: (a, b) => `${a} is a domain controller of ${b}`, text: () => "A domain controller has the password hashes of all accounts. Whoever controls it controls the domain." },
  GPLink: { title: (a, b) => `The policy ${a} applies to ${b}`, text: () => "What the policy says is done there with the highest rights, such as running a program." },
  GPOAppliesTo: { title: (a, b) => `The policy ${a} applies to ${b}`, text: () => "What the policy says is done there with the highest rights, such as running a program." },
  Contains: { title: (a, b) => `${b} is in ${a}`, text: () => "Rights that are set on a unit pass on to what is in it, and so do the policies linked to it." },
  GoldenCert: { title: (a, b) => `${a} has the key that certificates of ${b} are signed with`, text: () => "The certification authority runs there. Whoever controls it can make a certificate for any account, and sign in with it." },

  ADCSESC1: { title: certificate, text: () => "A template lets people choose the name in the certificate and gives certificates to sign in with, without anyone's approval (ESC1)." },
  ADCSESC3: { title: certificate, text: () => "A template makes it an enrolment agent, who may ask for certificates in the name of others (ESC3)." },
  ADCSESC4: { title: certificate, text: () => "It can change a template so that people may choose the name in the certificate, and then ask for one (ESC4)." },
  ADCSESC6a: { title: certificate, text: () => "The certification authority accepts any name that is added to a request (ESC6), and the domain controllers accept the result." },
  ADCSESC6b: { title: certificate, text: () => "The certification authority accepts any name that is added to a request (ESC6), and the domain controllers accept the result." },
  ADCSESC9a: { title: certificate, text: () => "A template leaves out who the certificate is for. It can give another account the name of an administrator for a moment and ask for one (ESC9)." },
  ADCSESC9b: { title: certificate, text: () => "A template leaves out who the certificate is for. It can give another account the name of an administrator for a moment and ask for one (ESC9)." },
  ADCSESC10a: { title: certificate, text: () => "The domain controllers accept weak matches between certificates and accounts. It can give another account the name of an administrator for a moment (ESC10)." },
  ADCSESC10b: { title: certificate, text: () => "The domain controllers accept weak matches between certificates and accounts. It can give another account the name of an administrator for a moment (ESC10)." },
  ADCSESC13: { title: (a, b) => `${a} gets the rights of ${b} with a certificate`, text: () => "A template is linked to the group. Whoever signs in with a certificate from it has the rights of its members (ESC13)." },
  CoerceAndRelayNTLMToADCS: { title: (a, b) => `${a} can get a certificate in the name of ${b}`, text: (_, b) => `${b} can be made to connect to an attacker, who passes its sign-in on to the web page of the certification authority (ESC8).` },
  CoerceAndRelayNTLMToSMB: { title: (a, b) => `${a} can take over ${b} with another computer's sign-in`, text: (_, b) => `${b} doesn't require SMB signing. Another computer that is administrator there can be made to connect to an attacker, who passes the sign-in on.` },
  CoerceAndRelayNTLMToLDAP: { title: (a, b) => `${a} can take over ${b} by passing its sign-in on to LDAP`, text: (_, b) => `${b} can be made to connect to an attacker, who passes the sign-in on to a domain controller and gives themselves access to the computer.` },
  CoerceAndRelayNTLMToLDAPS: { title: (a, b) => `${a} can take over ${b} by passing its sign-in on to LDAPS`, text: (_, b) => `${b} can be made to connect to an attacker, who passes the sign-in on to a domain controller and gives themselves access to the computer.` },
  SpoofSIDHistory: { title: (a, b) => `${a} can claim rights in ${b} over the trust`, text: () => "The trust doesn't filter SIDs. Whoever controls the one domain can make a ticket that says it belongs to a group in the other." },
  AbuseTGTDelegation: { title: (a, b) => `${a} can collect tickets from ${b} over the trust`, text: () => "Tickets can be passed on over this trust. Whoever controls a service with unconstrained delegation in the one domain can make a domain controller of the other connect to it." },
  SameForestTrust: { title: (a, b) => `${a} and ${b} are in one forest`, text: () => "Domains of one forest aren't separated from each other: whoever controls one can take over the others." },
  SyncedToADUser: { title: (a, b) => `${a} is the same person as ${b}`, text: () => "The account in the cloud and the one in the domain are kept in step, so a new password for the one also counts for the other." },
  SyncedToEntraUser: { title: (a, b) => `${a} is the same person as ${b}`, text: () => "The account in the domain and the one in the cloud are kept in step, so a new password for the one also counts for the other." },
};

/** Edges that describe how things hang together. By themselves they let nobody do anything. */
const DESCRIPTIVE = new Set([
  "GetChanges", "GetChangesAll", "GetChangesInFilteredSet", "Enroll", "AutoEnroll", "WritePKIEnrollmentFlag", "WritePKINameFlag", "NTAuthStoreFor", "TrustedForNTAuth", "EnterpriseCAFor", "RootCAFor", "AIACAFor", "PublishedTo", "IssuedSignedBy",
  "DelegatedEnrollmentAgent", "EnrollOnBehalfOf", "HostsCAService", "LocalToComputer", "MemberOfLocalGroup", "RemoteInteractiveLogonRight", "OIDGroupLink", "ExtendedByPolicy", "CrossForestTrust", "TrustedBy", "OwnsRaw", "WriteOwnerRaw", "PropagatesACEsTo", "ProtectAdminGroups", "HasTrustKeys", "ClaimSpecialIdentity", "ContainsIdentity",
]);
export const leads = (kind: string) => !DESCRIPTIVE.has(kind);

const ORDER = new Map(Object.keys(MEANINGS).map((k, i) => [k, i]));
/** When several edges join the same two objects, the one with the lowest number explains it best. */
export const preference = (kind: string) => ORDER.get(kind) ?? ORDER.size;

/** One step of an attack path in words. */
export function tell(kind: string, from: string, to: string, toKind: string): { title: string; text: string } {
  const m = Object.hasOwn(MEANINGS, kind) ? MEANINGS[kind] : undefined;
  if (!m) return { title: `${from} can reach ${to} (${kind})`, text: `BloodHound calls this step ${kind}.` };
  return { title: m.title(from, to), text: m.text(from, to, toKind) };
}

// ── The weakness behind an edge ──

/** Rights in an access list. */
const RIGHTS = new Set([
  "GenericAll", "GenericWrite", "Owns", "OwnsLimitedRights", "WriteOwner", "WriteOwnerLimitedRights", "WriteDacl", "AllExtendedRights", "ForceChangePassword", "AddMember", "AddSelf", "AddKeyCredentialLink", "AddAllowedToAct",
  "WriteAccountRestrictions", "WriteSPN", "WriteGPLink", "WriteAltSecurityIdentities", "WritePublicInformation", "ReadLAPSPassword", "SyncLAPSPassword", "ReadGMSAPassword",
]);
const CERTIFICATES: Record<string, Rule> = { ADCSESC1: "esc1", ADCSESC3: "esc3", ADCSESC4: "esc4", ADCSESC6a: "esc6", ADCSESC6b: "esc6", ADCSESC9a: "esc9", ADCSESC9b: "esc9", ADCSESC10a: "esc10", ADCSESC10b: "esc10", ADCSESC13: "esc13", CoerceAndRelayNTLMToADCS: "esc8", CoerceAndRelayNTLMToLDAP: "ldap-relay", CoerceAndRelayNTLMToLDAPS: "ldap-relay" };

export interface Weakness {
  rule: Rule;
  /** Written the same as in the checks, so both end up in one finding. */
  affected: string;
  domain: string;
  severity: Severity;
}

/**
 * What to fix about an edge. Null when nothing is wrong with it by itself: a
 * membership, or a right that belongs to an administrator.
 */
export function weaknessOf({ kind, from, to }: Edge): Weakness | null {
  const about = (rule: Rule, severity: Severity, affected = pair(from.name, to.name)): Weakness => ({ rule, severity, affected, domain: to.domain || from.domain });
  /** Everybody is worst, whatever it is. */
  const by = (severity: Severity): Severity => (from.everybody ? "critical" : severity);
  // Its own rights are what makes someone an administrator.
  const entitled = from.privileged && !from.everybody;

  if (kind === "HasSession") return to.privileged && !from.privileged ? about("privileged-sessions", "high", `${to.name} on ${from.name}`) : null;
  if (kind === "SpoofSIDHistory") return about("trust-sid-filtering", "medium");
  if (entitled) return null;
  if (kind === "HasSIDHistory") return to.privileged ? about("sid-history", "high") : null;

  if (RIGHTS.has(kind)) {
    if (to.kind === "domain" && (kind === "GenericAll" || kind === "AllExtendedRights")) return about("dcsync", by("high"));
    if (to.kind === "template") return about("esc4", by("high"));
    if (from.everybody) return about("rights-everybody", to.privileged ? "critical" : "high");
    return to.privileged ? about("rights-privileged", "high") : about("rights-on-path", "medium");
  }
  if (Object.hasOwn(CERTIFICATES, kind)) return about(CERTIFICATES[kind]!, kind.startsWith("ADCS") ? by("high") : "high");
  switch (kind) {
    case "DCSync":
      return about("dcsync", by("high"));
    case "ManageCA":
    case "ManageCertificates":
      return about("ca-managers", by("high"));
    case "MemberOf":
      return from.everybody && to.privileged ? about("everybody-privileged", "critical") : null;
    case "AdminTo":
      if (from.everybody) return about("everybody-local-admin", to.privileged ? "critical" : "high");
      return from.kind === "user" ? about("user-local-admin", to.privileged ? "high" : "medium") : null;
    case "CanRDP":
    case "CanPSRemote":
    case "ExecuteDCOM":
      return from.everybody ? about("everybody-remote-access", to.privileged ? "high" : "medium") : null;
    case "AllowedToDelegate":
      return to.privileged ? about("delegation-privileged", "high") : null;
    case "AllowedToAct":
      return about("rbcd", to.privileged || from.everybody ? "high" : "medium");
    case "CoerceToTGT":
      return about("unconstrained-delegation", "high", from.name);
    case "CoerceAndRelayNTLMToSMB":
      return about("smb-signing", to.privileged ? "high" : "medium", to.name);
    default:
      return null;
  }
}
