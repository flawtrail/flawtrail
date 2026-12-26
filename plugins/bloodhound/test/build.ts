// A small made-up domain in the shape the collectors write it: NORDLYS.EXAMPLE
// has nothing wrong with it, so each test only adds what it is about.

export const DOMAIN = "NORDLYS.EXAMPLE";
export const SID = "S-1-5-21-1111111111-2222222222-3333333333";
/** An id in the domain: sid(512) is Domain Admins. */
export const sid = (rid: number, domain = SID) => `${domain}-${rid}`;
/** An id every domain has: known("S-1-5-11") is Authenticated Users. */
export const known = (id: string, domain = DOMAIN) => `${domain}-${id}`;
export const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`.toUpperCase();

/** The day the data was collected, in Unix seconds. */
export const NOW = Date.UTC(2026, 5, 1) / 1000;
export const daysAgo = (days: number) => NOW - days * 86_400;

type Json = Record<string, unknown>;
export interface Thing extends Json {
  ObjectIdentifier: string;
  Properties: Json;
  Aces: unknown[];
}

export const ace = (by: string, right: string, type = "Group", inherited = false) => ({ PrincipalSID: by, PrincipalType: type, RightName: right, IsInherited: inherited });
export const ref = (id: string, type = "User") => ({ ObjectIdentifier: id, ObjectType: type });
const answer = (v: Json) => ({ Collected: true, FailureReason: null, ...v });

const thing = (id: string, name: string, properties: Json, more: Json): Thing => ({ ObjectIdentifier: id, Properties: { name, domain: DOMAIN, domainsid: SID, description: null, ...properties }, Aces: [ace(sid(512), "GenericAll")], IsDeleted: false, IsACLProtected: false, ContainedBy: null, ...more });

export const user = (rid: number, name: string, properties: Json = {}, more: Json = {}) =>
  thing(
    sid(rid),
    `${name}@${DOMAIN}`,
    {
      samaccountname: name, enabled: true, hasspn: false, serviceprincipalnames: [], dontreqpreauth: false, unconstraineddelegation: false, trustedtoauth: false, passwordnotreqd: false, pwdneverexpires: false, sensitive: true, admincount: false,
      encryptedtextpwdallowed: false, pwdlastset: daysAgo(100), lastlogon: daysAgo(2), lastlogontimestamp: daysAgo(9), userpassword: null, unixpassword: null, unicodepassword: null, sfupassword: null, ...properties,
    },
    { PrimaryGroupSID: sid(513), AllowedToDelegate: [], HasSIDHistory: [], SPNTargets: [], ...more },
  );
export const group = (id: string, name: string, members: { ObjectIdentifier: string; ObjectType: string }[] = [], more: Json = {}, properties: Json = {}) => thing(id, `${name}@${DOMAIN}`, { admincount: false, ...properties }, { Members: members, ...more });
export const computer = (rid: number, name: string, properties: Json = {}, more: Json = {}) =>
  thing(
    sid(rid),
    `${name}.${DOMAIN}`,
    { samaccountname: `${name}$`, enabled: true, haslaps: true, unconstraineddelegation: false, trustedtoauth: false, operatingsystem: "Windows Server 2022 Standard", isdc: false, pwdlastset: daysAgo(10), lastlogon: daysAgo(1), lastlogontimestamp: daysAgo(5), serviceprincipalnames: [], ...properties },
    {
      PrimaryGroupSID: sid(515), AllowedToDelegate: [], AllowedToAct: [], DumpSMSAPassword: [], HasSIDHistory: [], IsDC: false,
      Sessions: sessions(), PrivilegedSessions: sessions(), RegistrySessions: sessions(), LocalGroups: [localGroup(sid(rid), 544, [sid(512)])], UserRights: [],
      SmbInfo: answer({ Result: { SigningEnabled: true } }), NTLMRegistryData: answer({ Result: { LmCompatibilityLevel: 5, RequireSecuritySignature: 1 } }), ...more,
    },
  );
export const sessions = (...users: string[]) => answer({ Results: users.map((UserSID) => ({ UserSID, ComputerSID: "" })) });
export const NOT_COLLECTED = { Collected: false, FailureReason: "NotCollected", Results: [] };
export const localGroup = (on: string, end: number, members: string[]) => answer({ ObjectIdentifier: `${on}-${end}`, Name: "", LocalNames: [], Results: members.map((m) => ref(m, "Group")) });
export const domain = (properties: Json = {}, more: Json = {}) =>
  thing(SID, DOMAIN, { functionallevel: "2016", machineaccountquota: 0, minpwdlength: 14, lockoutthreshold: 10, pwdproperties: 1, pwdhistorylength: 24, collected: true, ...properties }, { ChildObjects: [], Trusts: [], Links: [], ...more });
export const plain = (id: string, name: string, more: Json = {}, properties: Json = {}) => thing(id, `${name}@${DOMAIN}`, properties, more);

export const SIGN_IN = "1.3.6.1.5.5.7.3.2";
export const template = (n: number, name: string, properties: Json = {}, more: Json = {}) =>
  thing(guid(n), `${name}@${DOMAIN}`, { enabled: true, enrolleesuppliessubject: false, authenticationenabled: true, requiresmanagerapproval: false, authorizedsignatures: 0, effectiveekus: [SIGN_IN], schemaversion: 2, nosecurityextension: false, ...properties }, more);
export const authority = (n: number, name: string, templates: string[], registry: Json = {}, more: Json = {}) =>
  thing(guid(n), `${name}@${DOMAIN}`, { caname: name, dnshostname: `CA01.${DOMAIN}` }, {
    Aces: [ace(known("S-1-5-11"), "Enroll")],
    EnabledCertTemplates: templates.map((t) => ref(t, "CertTemplate")),
    HostingComputer: sid(1201),
    CARegistryData: { IsUserSpecifiesSanEnabled: answer({ Value: false }), CASecurity: answer({ Data: [ace(known("S-1-5-32-544"), "ManageCA"), ace(known("S-1-5-11"), "Enroll")] }), RPCEncryptionEnforced: answer({ Value: true }), EnrollmentAgentRestrictions: answer({ Restrictions: [] }), ...registry },
    HttpEnrollmentEndpoints: [],
    ...more,
  });

export type World = Record<"users" | "groups" | "computers" | "domains" | "ous" | "containers" | "gpos" | "certtemplates" | "enterprisecas", Thing[]>;

/** People, groups, two servers, a domain controller and a certification authority, all as they should be. */
export function world(change: (w: World) => void = () => undefined): World {
  const w: World = {
    users: [
      user(500, "ADMINISTRATOR"),
      user(502, "KRBTGT", { enabled: false, hasspn: true, pwdlastset: daysAgo(60), lastlogon: 0, lastlogontimestamp: -1 }),
      user(1101, "ADM-KARI"),
      user(1102, "ADA"),
      user(1103, "BJORN"),
      user(1104, "SVC-BACKUP"),
      user(1105, "OLD-INTERN", { enabled: false }),
    ],
    groups: [
      group(sid(512), "DOMAIN ADMINS", [ref(sid(500)), ref(sid(1150), "Group")]),
      group(sid(519), "ENTERPRISE ADMINS", [ref(sid(500))]),
      group(known("S-1-5-32-544"), "ADMINISTRATORS", [ref(sid(512), "Group"), ref(sid(519), "Group"), ref(sid(500))]),
      // A group in a group: ADM-KARI is an administrator only through this one.
      group(sid(1150), "TIER0-PEOPLE", [ref(sid(1101))]),
      group(sid(513), "DOMAIN USERS"),
      group(sid(515), "DOMAIN COMPUTERS"),
      group(known("S-1-5-32-545"), "USERS", [ref(sid(513), "Group"), ref(known("S-1-5-11"), "Group")]),
      group(sid(1151), "HELPDESK", [ref(sid(1103))]),
    ],
    computers: [
      computer(1000, "DC01", { isdc: true, unconstraineddelegation: true, haslaps: false }, { IsDC: true, PrimaryGroupSID: sid(516), ContainedBy: ref(guid(1), "OU") }),
      computer(1201, "CA01"),
      computer(1202, "FILES01"),
      computer(1203, "WS01", { operatingsystem: "Windows 11 Enterprise" }),
    ],
    domains: [domain({}, { ChildObjects: [ref(guid(1), "OU"), ref(guid(2), "OU")], Links: [{ GUID: guid(11), IsEnforced: false }] })],
    ous: [plain(guid(1), "DOMAIN CONTROLLERS", { Links: [{ GUID: guid(12), IsEnforced: false }], ChildObjects: [] }), plain(guid(2), "SERVERS", { Links: [{ GUID: guid(13), IsEnforced: false }], ChildObjects: [ref(sid(1202), "Computer")] })],
    containers: [plain(guid(3), "ADMINSDHOLDER")],
    gpos: [plain(guid(11), "DEFAULT DOMAIN POLICY"), plain(guid(12), "DEFAULT DOMAIN CONTROLLERS POLICY"), plain(guid(13), "SERVER SETTINGS")],
    certtemplates: [template(21, "USER", { schemaversion: 1 }, { Aces: [ace(sid(513), "Enroll")] })],
    enterprisecas: [authority(31, "NORDLYS-CA", [guid(21)])],
  };
  change(w);
  return w;
}

const TYPES = ["users", "groups", "computers", "domains", "ous", "containers", "gpos", "certtemplates", "enterprisecas"] as const;
export const file = (type: string, data: unknown[], version = 6) => JSON.stringify({ data, meta: { methods: 46067, type, count: data.length, version } });
/** The files of a collection, as they are in the ZIP. */
export const collection = (w: Partial<World>, version = 6): Record<string, string> => Object.fromEntries(TYPES.flatMap((t) => (w[t] ? [[`20260601120000_${t}.json`, file(t, w[t], version)]] : [])));

/** Finds an object by the start of its name, to change it. */
export function find(list: Thing[], name: string): Thing {
  const t = list.find((x) => String(x.Properties.name).startsWith(name));
  if (!t) throw new Error(`No ${name}`);
  return t;
}

// ── A graph ──

export interface GraphNode {
  label: string;
  kind: string;
  id?: string;
  owned?: boolean;
  tierZero?: boolean;
}
/** A graph as the Export button writes it. `edges`: "from Kind to", by the key of the nodes. */
export function graph(nodes: Record<string, GraphNode>, edges: [from: string, kind: string, to: string][]) {
  const ids = new Map(Object.keys(nodes).map((k, i) => [k, String(100 + i)]));
  return {
    nodes: Object.fromEntries(Object.entries(nodes).map(([k, n]) => [ids.get(k)!, { label: n.label, kind: n.kind, kinds: ["Base", n.kind], objectId: n.id ?? guid(Number(ids.get(k))), isTierZero: !!n.tierZero, isOwnedObject: !!n.owned, lastSeen: "2026-06-01T12:00:00Z" }])),
    edges: edges.map(([from, kind, to], i) => ({ id: `rel_${i}`, source: ids.get(from)!, target: ids.get(to)!, label: kind, kind, lastSeen: "2026-06-01T12:00:00Z" })),
    literals: null,
  };
}
