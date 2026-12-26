import type { Computer, Directory, Domain, Link, Template, Thing } from "./directory.ts";
import { looksLikePassword } from "./passwords.ts";
import { oneLine } from "./text.ts";

// The files of a collector: SharpHound, bloodhound.py or RustHound. Each has
// the objects of one kind. Whatever is missing or has another shape than
// expected becomes undefined, so a check can tell "no" from "not known".

type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const object = (v: unknown): Json => (isObject(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const flag = (v: unknown) => (typeof v === "boolean" ? v : undefined);
function number(v: unknown): number | undefined {
  const n = typeof v === "string" && /^-?\d{1,15}$/.test(v) ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : undefined;
}
const words = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
/** Anything a value can be when an attribute is filled in. */
const filled = (v: unknown) => (typeof v === "string" ? !!v.trim() : Array.isArray(v) ? v.length > 0 : typeof v === "number");

/** An answer from a machine: null unless the collector got one. */
const answer = (v: unknown): Json | null => (isObject(v) && v.Collected === true ? v : null);

const KNOWN: Record<string, Thing["kind"] | null> = {
  users: "user",
  computers: "computer",
  groups: "group",
  domains: "domain",
  ous: "ou",
  containers: "container",
  gpos: "gpo",
  certtemplates: "template",
  enterprisecas: "ca",
  rootcas: "pki",
  ntauthstores: "pki",
  aiacas: "pki",
  // Nothing in these is judged.
  issuancepolicies: null,
  sites: null,
  siteservers: null,
  sitesubnets: null,
};

const OLD = "comes from SharpHound 3 or older, and this plugin reads version 4 and newer. Collect again with a current SharpHound, bloodhound.py or RustHound.";

/**
 * Takes what is needed from one file. Returns how many objects couldn't be
 * read, or null when the file isn't from a collector at all.
 */
export function readCollection(doc: unknown, file: string, dir: Directory, warn: (text: string) => void): number | null {
  if (!isObject(doc) || !isObject(doc.meta)) return null;
  const type = text(doc.meta.type).toLowerCase();
  if (type === "azure") throw new Error(`${file} is from AzureHound. This plugin only reads data about Active Directory.`);
  const version = number(doc.meta.version);
  // Old files name the list after what is in it.
  if ((version !== undefined && version < 4) || (!Array.isArray(doc.data) && Array.isArray(doc[type]))) throw new Error(`${file} ${OLD}`);
  if (!Array.isArray(doc.data)) return null;
  if (version !== undefined && version > 6) warn(`${file} has format version ${version}. This plugin knows 4 to 6, so check whether something is missing.`);
  const kind = Object.hasOwn(KNOWN, type) ? KNOWN[type] : undefined;
  if (kind === undefined) {
    warn(`${file} was left out: the plugin doesn't know what “${oneLine(type, 40)}” are.`);
    return 0;
  }
  dir.types.add(type);
  if (kind === null) return 0;

  let broken = 0;
  for (const o of doc.data as unknown[]) {
    const id = isObject(o) ? text(o.ObjectIdentifier).toUpperCase().slice(0, 200) : "";
    if (!id) broken++;
    else if ((o as Json).IsDeleted === true) dir.remove(id);
    else dir.add(read(kind, id, o as Json, dir));
  }
  return broken;
}

function read(kind: Thing["kind"], id: string, o: Json, dir: Directory): Thing {
  const p = object(o.Properties);
  const name = oneLine(text(p.name) || text(p.samaccountname), 200) || id;
  // SVC-SQL@NORDLYS.EXAMPLE and WS01.NORDLYS.EXAMPLE say where they belong too.
  const domain = dir.word((oneLine(text(p.domain), 200) || (kind === "domain" ? name : (/@([^@]+)$/.exec(name)?.[1] ?? ""))).toUpperCase());
  const base = { id: dir.word(id), name, domain, acl: dir.acl(o.Aces) };
  place(o, base.id, dir);

  switch (kind) {
    case "user":
      return {
        ...base,
        ...account(o, p, dir),
        kind,
        service: flag(p.hasspn) ?? (words(p.serviceprincipalnames)?.length ? true : undefined),
        noPreauth: flag(p.dontreqpreauth),
        passwordNotRequired: flag(p.passwordnotreqd),
        neverExpires: flag(p.pwdneverexpires),
        reversible: flag(p.encryptedtextpwdallowed),
        sensitive: flag(p.sensitive),
        managed: p.gmsa === true || p.msa === true || undefined,
        readable: some(["userpassword", "unixpassword", "unicodepassword", "sfupassword"].filter((a) => filled(p[a]))),
        hint: hint(p),
        sidHistory: some(ids(o.HasSIDHistory, dir)),
      };
    case "computer":
      return { ...base, ...account(o, p, dir), kind, hint: hint(p), ...machine(o, p, dir) };
    case "group":
      return { ...base, kind, hint: hint(p), members: ids(o.Members, dir) };
    case "domain":
      return { ...base, kind, ...domainOf(o, p) };
    case "ou":
      return { ...base, kind, links: links(o), blocks: flag(p.blocksinheritance) };
    case "template":
      return { ...base, kind, ...template(p) };
    case "ca":
      return { ...base, kind, ...authority(o, dir) };
    default:
      return { ...base, kind, adminSdHolder: kind === "container" && /^ADMINSDHOLDER(?:@|$)/i.test(name) ? true : undefined };
  }
}

/** Which container it is in. Newer files say it at the object, older ones at the container. */
function place(o: Json, id: string, dir: Directory) {
  const parent = object(o.ContainedBy).ObjectIdentifier;
  if (typeof parent === "string") dir.parents.set(id, dir.word(parent.toUpperCase()));
  for (const child of list(o.ChildObjects)) {
    const c = object(child).ObjectIdentifier;
    if (typeof c === "string") dir.parents.set(c.toUpperCase(), id);
  }
}

/** Ids, from the objects of current files or the plain texts of older ones. */
function ids(v: unknown, dir: Directory): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  for (const x of v as unknown[]) {
    const id = isObject(x) ? x.ObjectIdentifier : x;
    if (typeof id !== "string" || !id) continue;
    const known = dir.word(id.toUpperCase());
    if (isObject(x)) dir.hint(known, x.ObjectType);
    out.push(known);
  }
  return out;
}

const account = (o: Json, p: Json, dir: Directory) => ({
  enabled: flag(p.enabled),
  unconstrained: flag(p.unconstraineddelegation),
  passwordSet: seconds(p.pwdlastset),
  // One is exact but only from one domain controller, the other is up to two weeks old and from all of them.
  lastLogon: newest(seconds(p.lastlogon), seconds(p.lastlogontimestamp)),
  primaryGroup: typeof o.PrimaryGroupSID === "string" ? dir.word(o.PrimaryGroupSID.toUpperCase()) : undefined,
  delegatesTo: some(ids(o.AllowedToDelegate, dir) ?? words(p.allowedtodelegate)),
});
const some = <T>(v: T[] | undefined) => (v?.length ? v : undefined);
const newest = (a: number | undefined, b: number | undefined) => (a === undefined ? b : b === undefined ? a : Math.max(a, b));
/** Unix seconds. Some tools write milliseconds, and anything after the year 9999 isn't a date. */
function seconds(v: unknown): number | undefined {
  const n = number(v);
  const s = n !== undefined && n > 100_000_000_000 ? Math.trunc(n / 1000) : n;
  return s !== undefined && s < 253_402_300_800 ? s : undefined;
}
const hint = (p: Json) => (typeof p.description === "string" && looksLikePassword(p.description)) || undefined;

function machine(o: Json, p: Json, dir: Directory): Partial<Computer> {
  const groups = new Map<string, string[]>();
  const results = (v: Json) => ids(v.Results, dir) ?? [];
  for (const g of list(o.LocalGroups)) {
    const a = answer(g);
    const end = a && (/-(544|555|562|580)$/.exec(text(a.ObjectIdentifier))?.[1] ?? "");
    if (a && end) groups.set(end, results(a));
  }
  // Older files have a field for each of the four instead.
  for (const [field, end] of [["LocalAdmins", "544"], ["RemoteDesktopUsers", "555"], ["DcomUsers", "562"], ["PSRemoteUsers", "580"]] as const) {
    const a = answer(o[field]);
    if (a && !groups.has(end)) groups.set(end, results(a));
  }
  const right = list(o.UserRights).map(answer).find((a) => a?.Privilege === "SeRemoteInteractiveLogonRight");

  let sessions: string[] | undefined;
  for (const field of ["Sessions", "PrivilegedSessions", "RegistrySessions"]) {
    const a = answer(o[field]);
    if (!a) continue;
    sessions ??= [];
    for (const s of list(a.Results)) {
      const user = object(s).UserSID;
      if (typeof user === "string") sessions.push(dir.word(user.toUpperCase()));
    }
  }
  const smb = object(answer(o.SmbInfo)?.Result);
  const ntlm = object(answer(o.NTLMRegistryData)?.Result);
  const actors = some(ids(o.AllowedToAct, dir));
  return {
    laps: flag(p.haslaps),
    system: typeof p.operatingsystem === "string" ? dir.word(oneLine(p.operatingsystem, 100)) : undefined,
    isDc: flag(o.IsDC) ?? flag(p.isdc),
    signing: flag(smb.SigningEnabled) ?? (number(ntlm.RequireSecuritySignature) === 0 ? false : undefined),
    lmLevel: number(ntlm.LmCompatibilityLevel),
    actors,
    sessions: sessions && [...new Set(sessions)],
    admins: groups.get("544"),
    remote: groups.size ? { RDP: groups.get("555"), WinRM: groups.get("580"), DCOM: groups.get("562") } : undefined,
    rdpRight: right ? results(right) : undefined,
  };
}

const links = (o: Json): Link[] | undefined =>
  Array.isArray(o.Links) ? o.Links.filter(isObject).flatMap((l) => (typeof (l.Guid ?? l.GUID) === "string" ? [{ gpo: String(l.Guid ?? l.GUID).toUpperCase(), enforced: l.IsEnforced === true }] : [])) : undefined;

/** Older files have numbers where newer ones have words. */
const TRUST_TYPES = ["ParentChild", "CrossLink", "Forest", "External", "Unknown"];
const TRUST_DIRECTIONS = ["Disabled", "Inbound", "Outbound", "Bidirectional"];
const word = (v: unknown, all: string[]) => (typeof v === "number" ? (all[v] ?? "") : (all.find((w) => w.toLowerCase() === text(v).toLowerCase()) ?? ""));

const domainOf = (o: Json, p: Json): Partial<Domain> => ({
  links: links(o),
  machineQuota: number(p.machineaccountquota),
  minLength: number(p.minpwdlength),
  lockout: number(p.lockoutthreshold),
  history: number(p.pwdhistorylength),
  passwordFlags: number(p.pwdproperties),
  trusts: Array.isArray(o.Trusts)
    ? o.Trusts.filter(isObject).map((t) => ({ name: oneLine(text(t.TargetDomainName) || text(t.TargetDomainSid), 200).toUpperCase(), type: word(t.TrustType, TRUST_TYPES), direction: word(t.TrustDirection, TRUST_DIRECTIONS), filtering: flag(t.SidFilteringEnabled) }))
    : undefined,
});

const template = (p: Json): Partial<Template> => ({
  enabled: flag(p.enabled),
  chooseSubject: flag(p.enrolleesuppliessubject),
  authentication: flag(p.authenticationenabled),
  approval: flag(p.requiresmanagerapproval),
  signatures: number(p.authorizedsignatures),
  schema: number(p.schemaversion),
  usages: words(p.effectiveekus) ?? words(p.ekus),
});

function authority(o: Json, dir: Directory) {
  const registry = object(o.CARegistryData);
  const value = (field: string) => flag(answer(registry[field])?.Value);
  const security = answer(registry.CASecurity);
  const entries = [...list(o.Aces), ...list(security?.Data)];
  return {
    templates: ids(o.EnabledCertTemplates, dir),
    host: typeof o.HostingComputer === "string" ? o.HostingComputer.toUpperCase() : undefined,
    chooseSan: value("IsUserSpecifiesSanEnabled"),
    encrypted: value("RPCEncryptionEnforced"),
    // The rights in the settings of the service count; what the directory says is a copy of them.
    managers: dir.acl(security ? security.Data : o.Aces),
    enrollKnown: entries.some((e) => object(e).RightName === "Enroll") || undefined,
    agentsRestricted: list(answer(registry.EnrollmentAgentRestrictions)?.Restrictions).length > 0 || undefined,
    endpoints: Array.isArray(o.HttpEnrollmentEndpoints)
      ? o.HttpEnrollmentEndpoints.flatMap((e) => {
          const r = object(answer(e)?.Result);
          return text(r.Url) ? [{ url: oneLine(text(r.Url), 300), http: flag(r.ADCSWebEnrollmentHTTP), https: flag(r.ADCSWebEnrollmentHTTPS), epa: flag(r.ADCSWebEnrollmentEPA) }] : [];
        })
      : undefined,
  };
}
