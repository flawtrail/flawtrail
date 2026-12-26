import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes } from "@flawtrail/plugin-kit/testing";
import { ace, authority, computer, daysAgo, DOMAIN, find, group, guid, known, localGroup, plain, ref, sessions, sid, template, user, type World } from "./build.ts";
import { byRule, readWorld, rules } from "./plugin.ts";

// Every finding once with something that has to give it, and with everything
// that looks like it and mustn't. The domain has nothing else wrong with it,
// so a finding that shows up beside the expected one fails the test too.

afterAll(closeSandboxes);

const at = (name: string) => `${name}@${DOMAIN}`;
const pc = (name: string) => `${name}.${DOMAIN}`;
const EVERYONE = known("S-1-1-0");
const ANYONE = known("S-1-5-11");
const set = (list: World[keyof World], name: string, properties: Record<string, unknown>, more: Record<string, unknown> = {}) => {
  const t = find(list, name);
  Object.assign(t.Properties, properties);
  Object.assign(t, more);
  return t;
};
const give = (list: World[keyof World], name: string, ...aces: unknown[]) => find(list, name).Aces.push(...aces);
const yes = (v: Record<string, unknown>) => ({ Collected: true, FailureReason: null, ...v });

interface Case {
  /** "medium kerberoastable" */
  gives: string;
  when: (w: World) => void;
  affected: string[];
  /** Words the evidence has to have. */
  shows?: RegExp;
  /** The same, but privileged: how bad it is then. */
  worse?: { gives: string; when: (w: World) => void };
  not: Record<string, (w: World) => void>;
}

const CASES: Case[] = [
  {
    gives: "medium kerberoastable",
    when: (w) => set(w.users, "SVC-BACKUP", { hasspn: true, pwdlastset: daysAgo(2600) }),
    affected: [at("SVC-BACKUP")],
    shows: /SVC-BACKUP@NORDLYS\.EXAMPLE +2019-04-19 +2026-05-30/,
    worse: { gives: "high kerberoastable", when: (w) => set(w.users, "ADM-KARI", { hasspn: true }) },
    not: { disabled: (w) => set(w.users, "OLD-INTERN", { hasspn: true }), managed: (w) => set(w.users, "SVC-BACKUP", { hasspn: true, gmsa: true }), unknown: (w) => set(w.users, "SVC-BACKUP", { hasspn: null }), deleted: (w) => set(w.users, "SVC-BACKUP", { hasspn: true }, { IsDeleted: true }) },
  },
  {
    gives: "medium asrep-roastable",
    when: (w) => set(w.users, "BJORN", { dontreqpreauth: true }),
    affected: [at("BJORN")],
    worse: { gives: "high asrep-roastable", when: (w) => set(w.users, "ADM-KARI", { dontreqpreauth: true }) },
    not: { disabled: (w) => set(w.users, "OLD-INTERN", { dontreqpreauth: true }) },
  },
  {
    gives: "high password-attribute",
    when: (w) => set(w.users, "SVC-BACKUP", { userpassword: "Vinter2024!", unixpassword: "QUJDRDEyMw==" }),
    affected: [at("SVC-BACKUP")],
    shows: /SVC-BACKUP@NORDLYS\.EXAMPLE +userPassword, unixUserPassword/,
    worse: { gives: "critical password-attribute", when: (w) => set(w.users, "ADM-KARI", { sfupassword: "x" }) },
    not: { empty: (w) => set(w.users, "SVC-BACKUP", { userpassword: "", unixpassword: [], sfupassword: null }), disabled: (w) => set(w.users, "OLD-INTERN", { userpassword: "Vinter2024!" }) },
  },
  {
    gives: "medium password-description",
    when: (w) => {
      set(w.users, "SVC-BACKUP", { description: "Backup job. Password: Vinter2024!" });
      set(w.groups, "HELPDESK", { description: "felles passord er Sommer!23" });
      set(w.computers, "FILES01", { description: "local admin pw=Fil3server" });
    },
    affected: [pc("FILES01"), at("HELPDESK"), at("SVC-BACKUP")],
    worse: { gives: "high password-description", when: (w) => set(w.users, "ADM-KARI", { description: "pwd Vinter2024" }) },
    not: Object.fromEntries(["Password never expires", "Built-in account for administering the domain", "Password: see KeePass", "pw: ********", "Password changed 2024-01-12", "Resets passwords for users in Oslo2", "password: https://vault.example/x1", "Password = KB0012345", "Bypass 12345678"].map((description) => [description, (w: World) => set(w.users, "SVC-BACKUP", { description })])),
  },
  {
    gives: "medium password-not-required",
    when: (w) => set(w.users, "BJORN", { passwordnotreqd: true }),
    affected: [at("BJORN")],
    worse: { gives: "high password-not-required", when: (w) => set(w.users, "ADM-KARI", { passwordnotreqd: true }) },
    not: { disabled: (w) => set(w.users, "OLD-INTERN", { passwordnotreqd: true }) },
  },
  {
    gives: "medium reversible-encryption",
    when: (w) => set(w.users, "BJORN", { encryptedtextpwdallowed: true }),
    affected: [at("BJORN")],
    worse: { gives: "high reversible-encryption", when: (w) => set(w.users, "ADM-KARI", { encryptedtextpwdallowed: true }) },
    not: { disabled: (w) => set(w.users, "OLD-INTERN", { encryptedtextpwdallowed: true }) },
  },
  {
    gives: "medium privileged-passwords",
    when: (w) => {
      set(w.users, "ADM-KARI", { pwdneverexpires: true });
      set(w.users, "ADMINISTRATOR", { pwdlastset: daysAgo(3000) });
    },
    affected: [at("ADM-KARI"), at("ADMINISTRATOR")],
    not: { "an ordinary account": (w) => set(w.users, "BJORN", { pwdneverexpires: true, pwdlastset: daysAgo(3000) }), "has to change it": (w) => set(w.users, "ADM-KARI", { pwdlastset: 0 }), disabled: (w) => set(w.users, "ADM-KARI", { pwdneverexpires: true, enabled: false }) },
  },
  {
    gives: "high sid-history",
    when: (w) => set(w.users, "BJORN", {}, { HasSIDHistory: [ref(sid(512), "Group")] }),
    affected: [`${at("BJORN")} → ${at("DOMAIN ADMINS")}`],
    not: { "of an ordinary account": (w) => set(w.users, "BJORN", {}, { HasSIDHistory: [ref("S-1-5-21-9-9-9-1105")] }), "an administrator already": (w) => set(w.users, "ADM-KARI", {}, { HasSIDHistory: [ref(sid(512), "Group")] }) },
  },
  {
    gives: "low krbtgt-old",
    when: (w) => set(w.users, "KRBTGT", { pwdlastset: daysAgo(800) }),
    affected: [at("KRBTGT")],
    shows: /2 years/,
    worse: { gives: "medium krbtgt-old", when: (w) => set(w.users, "KRBTGT", { pwdlastset: daysAgo(4000) }) },
    not: { recent: (w) => set(w.users, "KRBTGT", { pwdlastset: daysAgo(170) }), unknown: (w) => set(w.users, "KRBTGT", { pwdlastset: null }) },
  },
  {
    gives: "medium password-policy",
    when: (w) => set(w.domains, DOMAIN, { minpwdlength: 7, lockoutthreshold: 0, pwdproperties: 16, pwdhistorylength: 0 }),
    affected: [DOMAIN],
    shows: /Shortest password +7 characters\nLockout after wrong passwords +never\nPasswords that can be read back +stored for everyone\nRules for characters +none/,
    not: { "long passwords without rules": (w) => set(w.domains, DOMAIN, { pwdproperties: 0, pwdhistorylength: 1 }), unknown: (w) => set(w.domains, DOMAIN, { minpwdlength: null, lockoutthreshold: null, pwdproperties: null, pwdhistorylength: null }) },
  },
  {
    gives: "low password-policy",
    when: (w) => set(w.domains, DOMAIN, { minpwdlength: 8 }),
    affected: [DOMAIN],
    not: {},
  },
  {
    gives: "low machine-account-quota",
    when: (w) => set(w.domains, DOMAIN, { machineaccountquota: 10 }),
    affected: [DOMAIN],
    not: { unknown: (w) => set(w.domains, DOMAIN, { machineaccountquota: null }) },
  },
  {
    gives: "medium trust-sid-filtering",
    when: (w) => {
      find(w.domains, DOMAIN).Trusts = [
        { TargetDomainSid: "S-1-5-21-4-4-4", TargetDomainName: "PARTNER.EXAMPLE", IsTransitive: false, TrustDirection: "Outbound", TrustType: "External", SidFilteringEnabled: false },
        // The numbers of older files: both ways, with a forest.
        { TargetDomainSid: "S-1-5-21-5-5-5", TargetDomainName: "OLD.EXAMPLE", IsTransitive: true, TrustDirection: 3, TrustType: 2, SidFilteringEnabled: false },
      ];
    },
    affected: [`OLD.EXAMPLE → ${DOMAIN}`, `PARTNER.EXAMPLE → ${DOMAIN}`],
    not: {
      "filtered, inside the forest, and the other way": (w) => {
        const trust = { TargetDomainSid: "S-1-5-21-4-4-4", TargetDomainName: "PARTNER.EXAMPLE", TrustDirection: "Bidirectional", TrustType: "Forest", SidFilteringEnabled: false };
        find(w.domains, DOMAIN).Trusts = [{ ...trust, SidFilteringEnabled: true }, { ...trust, TrustType: "ParentChild" }, { ...trust, TrustDirection: "Inbound" }, { ...trust, SidFilteringEnabled: null }];
      },
    },
  },
  {
    gives: "high unconstrained-delegation",
    when: (w) => {
      set(w.computers, "FILES01", { unconstraineddelegation: true });
      set(w.users, "SVC-BACKUP", { unconstraineddelegation: true });
    },
    affected: [pc("FILES01"), at("SVC-BACKUP")],
    not: { "a read-only domain controller": (w) => set(w.computers, "FILES01", { unconstraineddelegation: true }, { PrimaryGroupSID: sid(521) }), disabled: (w) => set(w.computers, "FILES01", { unconstraineddelegation: true, enabled: false }) },
  },
  {
    gives: "high delegation-privileged",
    when: (w) => {
      set(w.users, "SVC-BACKUP", {}, { AllowedToDelegate: [ref(sid(1000), "Computer")] });
      // The service, as older files write it.
      set(w.computers, "WS01", {}, { AllowedToDelegate: ["cifs/dc01.nordlys.example"] });
    },
    affected: [`${at("SVC-BACKUP")} → ${pc("DC01")}`, `${pc("WS01")} → ${pc("DC01")}`],
    not: { "to an ordinary server": (w) => set(w.users, "SVC-BACKUP", {}, { AllowedToDelegate: [ref(sid(1202), "Computer")] }) },
  },
  {
    gives: "medium rbcd",
    when: (w) => set(w.computers, "FILES01", {}, { AllowedToAct: [ref(sid(1203), "Computer")] }),
    affected: [`${pc("WS01")} → ${pc("FILES01")}`],
    worse: { gives: "high rbcd", when: (w) => set(w.computers, "DC01", {}, { AllowedToAct: [ref(sid(1203), "Computer")] }) },
    not: { "an administrator": (w) => set(w.computers, "FILES01", {}, { AllowedToAct: [ref(sid(1101))] }), "a deleted account": (w) => set(w.computers, "FILES01", {}, { AllowedToAct: [{ ObjectIdentifier: sid(1999), ObjectType: "Base" }] }) },
  },
  {
    gives: "medium laps-missing",
    when: (w) => set(w.computers, "FILES01", { haslaps: false }),
    affected: [pc("FILES01")],
    not: { "gone for months": (w) => set(w.computers, "FILES01", { haslaps: false, lastlogon: daysAgo(100), lastlogontimestamp: daysAgo(101) }), linux: (w) => set(w.computers, "FILES01", { haslaps: false, operatingsystem: "Ubuntu 24.04" }), unknown: (w) => set(w.computers, "FILES01", { haslaps: null }) },
  },
  {
    gives: "medium unsupported-windows",
    when: (w) => {
      set(w.computers, "FILES01", { operatingsystem: "Windows Server 2012 R2 Standard" });
      set(w.computers, "WS01", { operatingsystem: "WINDOWS 10 ENTERPRISE" });
    },
    affected: [pc("FILES01"), pc("WS01")],
    shows: /Windows Server 2012 R2 Standard +2023-10-10/,
    worse: { gives: "high unsupported-windows", when: (w) => set(w.computers, "WS01", { operatingsystem: "Windows 7 Professional" }) },
    not: { "in use long ago": (w) => set(w.computers, "WS01", { operatingsystem: "Windows 7 Professional", lastlogon: daysAgo(900), lastlogontimestamp: daysAgo(900) }), "a long-term version": (w) => set(w.computers, "WS01", { operatingsystem: "Windows 10 Enterprise LTSC" }), supported: (w) => set(w.computers, "WS01", { operatingsystem: "Windows Server 2016 Datacenter" }) },
  },
  {
    gives: "medium smb-signing",
    when: (w) => {
      set(w.computers, "FILES01", {}, { SmbInfo: yes({ Result: { SigningEnabled: false } }) });
      set(w.computers, "WS01", {}, { SmbInfo: null, NTLMRegistryData: yes({ Result: { RequireSecuritySignature: 0 } }) });
    },
    affected: [pc("FILES01"), pc("WS01")],
    worse: { gives: "high smb-signing", when: (w) => set(w.computers, "DC01", {}, { SmbInfo: yes({ Result: { SigningEnabled: false } }) }) },
    not: { "no answer": (w) => set(w.computers, "FILES01", {}, { SmbInfo: { Collected: false, FailureReason: "Timeout", Result: { SigningEnabled: false } }, NTLMRegistryData: null }) },
  },
  {
    gives: "medium ntlmv1",
    when: (w) => set(w.computers, "FILES01", {}, { NTLMRegistryData: yes({ Result: { LmCompatibilityLevel: 1 } }) }),
    affected: [pc("FILES01")],
    not: { "not set": (w) => set(w.computers, "FILES01", {}, { NTLMRegistryData: yes({ Result: { LmCompatibilityLevel: null } }) }), "no answer": (w) => set(w.computers, "FILES01", {}, { NTLMRegistryData: { Collected: false, Result: { LmCompatibilityLevel: 0 } } }) },
  },
  {
    gives: "high privileged-sessions",
    when: (w) => set(w.computers, "WS01", {}, { Sessions: sessions(sid(1102), sid(1101)), RegistrySessions: sessions(sid(1101)) }),
    affected: [`${at("ADM-KARI")} on ${pc("WS01")}`],
    not: { "on a domain controller": (w) => set(w.computers, "DC01", {}, { Sessions: sessions(sid(1101)) }), "no answer": (w) => set(w.computers, "WS01", {}, { Sessions: { ...sessions(sid(1101)), Collected: false } }), "of an ordinary account": (w) => set(w.computers, "WS01", {}, { Sessions: sessions(sid(1103)) }) },
  },
  {
    gives: "high everybody-local-admin",
    when: (w) => {
      set(w.computers, "FILES01", {}, { LocalGroups: [localGroup(sid(1202), 544, [sid(512), sid(513)])] });
      // Through a group that everyone is in.
      w.groups.push(group(sid(1160), "ALL STAFF", [ref(sid(513), "Group")]));
      set(w.computers, "WS01", {}, { LocalGroups: [localGroup(sid(1203), 544, [sid(1160)])] });
    },
    affected: [`${at("ALL STAFF")} → ${pc("WS01")}`, `${at("DOMAIN USERS")} → ${pc("FILES01")}`],
    shows: /ALL STAFF@NORDLYS\.EXAMPLE \(has DOMAIN USERS@NORDLYS\.EXAMPLE in it\)/,
    not: { "a small group": (w) => set(w.computers, "FILES01", {}, { LocalGroups: [localGroup(sid(1202), 544, [sid(1151)])] }), "the local users": (w) => set(w.computers, "FILES01", {}, { LocalGroups: [localGroup(sid(1202), 545, [sid(513)])] }) },
  },
  {
    gives: "medium everybody-remote-access",
    when: (w) => set(w.computers, "FILES01", {}, { LocalGroups: [localGroup(sid(1202), 555, [sid(513)]), localGroup(sid(1202), 580, [sid(513)])] }),
    affected: [`${at("DOMAIN USERS")} → ${pc("FILES01")}`],
    shows: /RDP, WinRM/,
    worse: { gives: "high everybody-remote-access", when: (w) => set(w.computers, "DC01", {}, { LocalGroups: [localGroup(sid(1000), 562, [sid(513)])] }) },
    not: { "in the group, but without the right": (w) => set(w.computers, "FILES01", {}, { LocalGroups: [localGroup(sid(1202), 555, [sid(513)])], UserRights: [yes({ Privilege: "SeRemoteInteractiveLogonRight", Results: [ref(known("S-1-5-32-544"), "Group")] })] }) },
  },
  {
    gives: "high dcsync",
    when: (w) => {
      // One right directly and one through a group.
      w.groups.push(group(sid(1170), "REPLICATION", [ref(sid(1104))]));
      give(w.domains, DOMAIN, ace(sid(1104), "GetChanges", "User"), ace(sid(1170), "GetChangesAll"), ace(sid(1151), "GenericAll"), ace(sid(1102), "GetChanges", "User"));
    },
    affected: [`${at("HELPDESK")} → ${DOMAIN}`, `${at("SVC-BACKUP")} → ${DOMAIN}`],
    not: { "one right only": (w) => give(w.domains, DOMAIN, ace(sid(1104), "GetChanges", "User"), ace(known("S-1-5-9"), "GetChangesAll")), "built-in groups": (w) => give(w.domains, DOMAIN, ...["GetChanges", "GetChangesAll"].flatMap((r) => [ace(sid(516), r), ace(known("S-1-5-32-544"), r), ace(sid(1101), r, "User")])), disabled: (w) => give(w.domains, DOMAIN, ace(sid(1105), "AllExtendedRights", "User")) },
  },
  {
    gives: "medium dcsync",
    when: (w) => {
      w.users.push(user(1180, "MSOL_4f2a91c0d3e5"));
      give(w.domains, DOMAIN, ace(sid(1180), "GetChanges", "User"), ace(sid(1180), "GetChangesAll", "User"));
    },
    affected: [`${at("MSOL_4f2a91c0d3e5")} → ${DOMAIN}`],
    not: {},
  },
  {
    gives: "high rights-privileged",
    when: (w) => {
      give(w.users, "ADM-KARI", ace(sid(1151), "ForceChangePassword"), ace(sid(1151), "WriteSPN", "Group", true));
      give(w.gpos, "DEFAULT DOMAIN CONTROLLERS POLICY", ace(sid(1102), "WriteDacl", "User"));
      give(w.ous, "DOMAIN CONTROLLERS", ace(sid(1102), "WriteGPLink", "User"));
      give(w.containers, "ADMINSDHOLDER", ace(sid(1102), "GenericAll", "User"));
      give(w.domains, DOMAIN, ace(sid(1102), "WriteOwner", "User"));
    },
    affected: ["ADMINSDHOLDER", "DEFAULT DOMAIN CONTROLLERS POLICY", "DOMAIN CONTROLLERS"].map((x) => `${at("ADA")} → ${at(x)}`).concat(`${at("ADA")} → ${DOMAIN}`, `${at("HELPDESK")} → ${at("ADM-KARI")}`),
    shows: /HELPDESK@NORDLYS\.EXAMPLE +ForceChangePassword, WriteSPN +ADM-KARI@NORDLYS\.EXAMPLE +user +yes/,
    not: {
      "over ordinary accounts": (w) => give(w.users, "SVC-BACKUP", ace(sid(1151), "GenericAll")),
      "of an administrator": (w) => give(w.users, "ADMINISTRATOR", ace(sid(1101), "GenericAll", "User"), ace(sid(1150), "WriteDacl"), ace(known("S-1-5-32-548"), "GenericAll"), ace(sid(526), "AddKeyCredentialLink"), ace(known("S-1-3-0"), "GenericAll"), ace(known("S-1-5-10"), "GenericAll")),
      "of a disabled or deleted account": (w) => give(w.users, "ADM-KARI", ace(sid(1105), "GenericAll", "User"), ace(sid(1998), "GenericAll", "Base")),
      "a policy that isn't used on them": (w) => give(w.gpos, "SERVER SETTINGS", ace(sid(1151), "GenericAll")),
      "that only reads, or that nobody knows": (w) => give(w.users, "ADM-KARI", ace(sid(1151), "ReadSomething"), ace(sid(1151), "Enroll")),
    },
  },
  {
    gives: "high rights-everybody",
    when: (w) => {
      give(w.users, "SVC-BACKUP", ace(ANYONE, "GenericWrite"));
      give(w.computers, "FILES01", ace(sid(515), "ReadLAPSPassword"));
      give(w.gpos, "SERVER SETTINGS", ace(EVERYONE, "WriteDacl"));
    },
    affected: [`${at("AUTHENTICATED USERS")} → ${at("SVC-BACKUP")}`, `${at("DOMAIN COMPUTERS")} → ${pc("FILES01")}`, `${at("EVERYONE")} → ${at("SERVER SETTINGS")}`],
    worse: { gives: "critical rights-everybody", when: (w) => give(w.users, "KRBTGT", ace(ANYONE, "GenericWrite")) },
    not: { "over a disabled account": (w) => give(w.users, "OLD-INTERN", ace(ANYONE, "GenericAll")), "the right to enrol": (w) => give(w.certtemplates, "USER", ace(ANYONE, "Enroll")) },
  },
  {
    gives: "high esc1",
    when: (w) => offer(w, template(22, "VPN", { enrolleesuppliessubject: true }, { Aces: [ace(sid(1151), "Enroll")] })),
    affected: [at("VPN")],
    shows: /VPN@NORDLYS\.EXAMPLE +HELPDESK@NORDLYS\.EXAMPLE +NORDLYS-CA@NORDLYS\.EXAMPLE/,
    not: {
      approval: (w) => offer(w, template(22, "VPN", { enrolleesuppliessubject: true, requiresmanagerapproval: true }, { Aces: [ace(ANYONE, "Enroll")] })),
      signatures: (w) => offer(w, template(22, "VPN", { enrolleesuppliessubject: true, authorizedsignatures: 1 }, { Aces: [ace(ANYONE, "Enroll")] })),
      "not for signing in": (w) => offer(w, template(22, "WEB", { enrolleesuppliessubject: true, authenticationenabled: false, effectiveekus: ["1.3.6.1.5.5.7.3.1"] }, { Aces: [ace(ANYONE, "Enroll")] })),
      "administrators only": (w) => offer(w, template(22, "VPN", { enrolleesuppliessubject: true }, { Aces: [ace(sid(512), "Enroll"), ace(sid(1101), "Enroll", "User")] })),
      "not offered": (w) => w.certtemplates.push(template(22, "VPN", { enrolleesuppliessubject: true }, { Aces: [ace(ANYONE, "Enroll")] })),
      "nobody may ask the authority": (w) => {
        offer(w, template(22, "VPN", { enrolleesuppliessubject: true }, { Aces: [ace(ANYONE, "Enroll")] }));
        const ca = find(w.enterprisecas, "NORDLYS-CA");
        ca.Aces = [ace(sid(512), "Enroll")];
        ca.CARegistryData = {};
      },
      "unknown whether someone approves": (w) => offer(w, template(22, "VPN", { enrolleesuppliessubject: true, requiresmanagerapproval: null }, { Aces: [ace(ANYONE, "Enroll")] })),
    },
  },
  {
    gives: "medium esc2",
    when: (w) => offer(w, template(23, "ANYTHING", { effectiveekus: ["2.5.29.37.0"] }, { Aces: [ace(sid(1151), "Enroll")] })),
    affected: [at("ANYTHING")],
    worse: { gives: "high esc2", when: (w) => offer(w, template(23, "ANYTHING", { effectiveekus: [] }, { Aces: [ace(sid(513), "Enroll")] })) },
    not: { "purposes aren't known": (w) => offer(w, template(23, "ANYTHING", { effectiveekus: null }, { Aces: [ace(ANYONE, "Enroll")] })) },
  },
  {
    gives: "high esc3",
    // The template USER is of version 1, so it takes requests in the name of others.
    when: (w) => offer(w, template(24, "AGENT", { authenticationenabled: false, effectiveekus: ["1.3.6.1.4.1.311.20.2.1"] }, { Aces: [ace(sid(1151), "Enroll")] })),
    affected: [at("AGENT")],
    not: {
      "agents are limited": (w) => {
        offer(w, template(24, "AGENT", { authenticationenabled: false, effectiveekus: ["1.3.6.1.4.1.311.20.2.1"] }, { Aces: [ace(ANYONE, "Enroll")] }));
        (find(w.enterprisecas, "NORDLYS-CA").CARegistryData as Record<string, unknown>).EnrollmentAgentRestrictions = yes({ Restrictions: [{ AccessType: "AccessAllowedCallback", Agent: ref(sid(1151), "Group") }] });
      },
      "nothing takes their requests": (w) => {
        set(w.certtemplates, "USER", { schemaversion: 2 });
        offer(w, template(24, "AGENT", { authenticationenabled: false, effectiveekus: ["1.3.6.1.4.1.311.20.2.1"] }, { Aces: [ace(ANYONE, "Enroll")] }));
      },
    },
  },
  {
    gives: "high esc4",
    when: (w) => give(w.certtemplates, "USER", ace(sid(1151), "WriteDacl"), ace(sid(1103), "WritePKINameFlag", "User"), ace(sid(1103), "WritePKIEnrollmentFlag", "User")),
    affected: [`${at("BJORN")} → ${at("USER")}`, `${at("HELPDESK")} → ${at("USER")}`],
    worse: { gives: "critical esc4", when: (w) => give(w.certtemplates, "USER", ace(ANYONE, "GenericAll")) },
    not: { "one flag only": (w) => give(w.certtemplates, "USER", ace(sid(1103), "WritePKINameFlag", "User")), "not offered": (w) => w.certtemplates.push(template(29, "OLD", {}, { Aces: [ace(sid(1151), "GenericAll")] })) },
  },
  {
    gives: "medium esc6",
    when: (w) => registry(w, { IsUserSpecifiesSanEnabled: yes({ Value: true }) }),
    affected: [at("NORDLYS-CA")],
    not: { "no answer": (w) => registry(w, { IsUserSpecifiesSanEnabled: { Collected: false, Value: true } }) },
  },
  {
    gives: "high esc8",
    when: (w) => pages(w, { Url: "http://ca01/certsrv/", ADCSWebEnrollmentHTTP: true, ADCSWebEnrollmentHTTPS: false, ADCSWebEnrollmentEPA: false }, { Url: "https://ca01/ces/", ADCSWebEnrollmentHTTP: false, ADCSWebEnrollmentHTTPS: true, ADCSWebEnrollmentEPA: false }),
    affected: [at("NORDLYS-CA")],
    shows: /http:\/\/ca01\/certsrv\/ +yes\n.*https:\/\/ca01\/ces\/ +yes/,
    not: {
      protected: (w) => pages(w, { Url: "https://ca01/certsrv/", ADCSWebEnrollmentHTTP: false, ADCSWebEnrollmentHTTPS: true, ADCSWebEnrollmentEPA: true }),
      "protection isn't known": (w) => pages(w, { Url: "https://ca01/certsrv/", ADCSWebEnrollmentHTTPS: true }),
      "no answer": (w) => (find(w.enterprisecas, "NORDLYS-CA").HttpEnrollmentEndpoints = [{ Collected: false, Result: { Url: "http://ca01/certsrv/", ADCSWebEnrollmentHTTP: true } }]),
    },
  },
  {
    gives: "high esc11",
    when: (w) => registry(w, { RPCEncryptionEnforced: yes({ Value: false }) }),
    affected: [at("NORDLYS-CA")],
    not: { "no answer": (w) => registry(w, { RPCEncryptionEnforced: { Collected: false, Value: false } }) },
  },
  {
    gives: "high ca-managers",
    when: (w) => registry(w, { CASecurity: yes({ Data: [ace(sid(1151), "ManageCertificates"), ace(sid(1151), "ManageCA"), ace(known("S-1-5-32-544"), "ManageCA"), ace(`${sid(1201)}-544`, "ManageCA")] }) }),
    affected: [`${at("HELPDESK")} → ${at("NORDLYS-CA")}`],
    worse: { gives: "critical ca-managers", when: (w) => registry(w, { CASecurity: yes({ Data: [ace(ANYONE, "ManageCA")] }) }) },
    not: { administrators: (w) => registry(w, { CASecurity: yes({ Data: [ace(sid(1101), "ManageCA", "User"), ace(sid(519), "ManageCA")] }) }) },
  },
];

function offer(w: World, t: ReturnType<typeof template>) {
  w.certtemplates.push(t);
  (find(w.enterprisecas, "NORDLYS-CA").EnabledCertTemplates as unknown[]).push(ref(t.ObjectIdentifier, "CertTemplate"));
}
const registry = (w: World, change: Record<string, unknown>) => Object.assign(find(w.enterprisecas, "NORDLYS-CA").CARegistryData as object, change);
const pages = (w: World, ...results: Record<string, unknown>[]) => (find(w.enterprisecas, "NORDLYS-CA").HttpEnrollmentEndpoints = results.map((Result) => yes({ Result })));

it("finds nothing in a healthy domain", async () => {
  expect(await readWorld()).toEqual({ issues: [], attackPaths: [], skipped: 1, warnings: ["Left out, because they only inform: Accounts that control the domain. Include informational issues to import them."] });
});

describe.each(CASES)("$gives", ({ gives, when, affected, shows, worse, not }) => {
  const rule = gives.split(" ")[1]!;
  it("is found", async () => {
    const r = await readWorld(when);
    expect(rules(r)).toEqual([gives]);
    const issue = r.issues[0]!;
    expect(issue.affected).toEqual(affected);
    expect(issue.group).toBe(DOMAIN);
    expect(issue.evidence).toHaveLength(1);
    if (shows) expect(issue.evidence[0]!.text).toMatch(shows);
    for (const text of [issue.title, issue.description, issue.impact, issue.recommendation]) expect(text).toBeTruthy();
    expect(issue.references.length).toBeGreaterThan(0);
    if (worse) expect(rules(await readWorld(worse.when))).toEqual([worse.gives]);
  });
  for (const [why, change] of Object.entries(not))
    it(`isn't: ${why}`, async () => {
      expect(rules(await readWorld(change)).filter((x) => x.endsWith(` ${rule}`))).toEqual([]);
    });
});

describe("everyone in a privileged group", () => {
  it("is critical, and doesn't make everything else fine", async () => {
    const r = await readWorld((w) => {
      find(w.groups, "TIER0-PEOPLE").Members = [ref(sid(1101)), ref(sid(513), "Group")];
      set(w.users, "SVC-BACKUP", { hasspn: true });
      give(w.users, "ADMINISTRATOR", ace(sid(1151), "GenericAll"));
    });
    expect(byRule(r, "everybody-privileged")).toMatchObject({ severity: "critical", affected: [`${at("TIER0-PEOPLE")} → ${at("DOMAIN ADMINS")}`], evidence: [{ text: expect.stringContaining("(has DOMAIN USERS@NORDLYS.EXAMPLE in it)") }] });
    expect(byRule(r, "kerberoastable").severity).toBe("medium");
    expect(byRule(r, "rights-privileged").affected).toEqual([`${at("HELPDESK")} → ${at("ADMINISTRATOR")}`]);
  });
});

describe("who is privileged", () => {
  it("follows groups in groups, also in a circle, and the primary group", async () => {
    const r = await readWorld((w) => {
      find(w.groups, "TIER0-PEOPLE").Members = [ref(sid(1161), "Group")];
      w.groups.push(group(sid(1161), "INNER", [ref(sid(1162), "Group")]), group(sid(1162), "INNERMOST", [ref(sid(1150), "Group"), ref(sid(1102))]));
      set(w.users, "ADA", { dontreqpreauth: true });
      set(w.users, "BJORN", { dontreqpreauth: true }, { PrimaryGroupSID: sid(512) });
      set(w.users, "SVC-BACKUP", { dontreqpreauth: true });
    });
    const text = byRule(r, "asrep-roastable").evidence[0]!.text!;
    expect(byRule(r, "asrep-roastable")).toMatchObject({ severity: "high", affected: [at("ADA"), at("BJORN"), at("SVC-BACKUP")] });
    expect(text).toMatch(/ADA@\S+ +yes/);
    expect(text).toMatch(/BJORN@\S+ +yes/);
    expect(text).toMatch(/SVC-BACKUP@\S+ +2026/);
  });

  it("has the server of the certification authority, and its database", async () => {
    const r = await readWorld((w) => {
      set(w.computers, "CA01", {}, { LocalGroups: [localGroup(sid(1201), 544, [sid(513)])], Sessions: sessions(sid(1101)) });
      give(w.enterprisecas, "NORDLYS-CA", ace(sid(1151), "GenericAll"));
    });
    expect(rules(r)).toContain("critical everybody-local-admin");
    expect(byRule(r, "rights-privileged").affected).toEqual([`${at("HELPDESK")} → ${at("NORDLYS-CA")}`]);
    expect(rules(r).join()).not.toContain("privileged-sessions");
  });

  it("doesn't have a policy that a unit blocks", async () => {
    const change = (blocks: boolean, enforced: boolean) => (w: World) => {
      set(w.ous, "DOMAIN CONTROLLERS", { blocksinheritance: blocks }, { Links: [] });
      find(w.domains, DOMAIN).Links = [{ GUID: guid(13), IsEnforced: enforced }];
      // Everyone who is privileged is in that unit too.
      for (const u of w.users) u.ContainedBy = ref(guid(1), "OU");
      give(w.gpos, "SERVER SETTINGS", ace(sid(1151), "GenericAll"));
    };
    expect(rules(await readWorld(change(true, false)))).toEqual([]);
    expect(rules(await readWorld(change(false, false)))).toEqual(["high rights-privileged"]);
    expect(rules(await readWorld(change(true, true)))).toEqual(["high rights-privileged"]);
  });
});

describe("informational findings", () => {
  const change = (w: World) => {
    set(w.users, "BJORN", { lastlogon: 0, lastlogontimestamp: daysAgo(400), pwdneverexpires: true });
    set(w.users, "ADM-KARI", { sensitive: false });
    set(w.computers, "WS01", { lastlogon: daysAgo(400), lastlogontimestamp: daysAgo(400) });
  };
  it("are counted when nobody asked for them", async () => {
    const r = await readWorld(change);
    expect(r).toMatchObject({ issues: [], skipped: 5, warnings: [expect.stringContaining("Enabled accounts that nobody uses; Enabled computers that nobody uses; Ordinary accounts have")] });
  });
  it("come along when someone did", async () => {
    const r = await readWorld(change, true);
    expect(rules(r)).toEqual(["info inactive-accounts", "info inactive-computers", "info password-never-expires", "info privileged-accounts", "info privileged-delegable"]);
    expect(byRule(r, "privileged-accounts").affected).toEqual([at("ADM-KARI"), at("ADMINISTRATOR")]);
    expect(byRule(r, "privileged-delegable").affected).toEqual([at("ADM-KARI")]);
    expect(r).toMatchObject({ skipped: 0, warnings: [] });
  });
  it("leave out who is in Protected Users", async () => {
    const r = await readWorld((w) => {
      change(w);
      w.groups.push(group(sid(525), "PROTECTED USERS", [ref(sid(1150), "Group")]));
    }, true);
    expect(rules(r)).not.toContain("info privileged-delegable");
  });
});

it("never repeats a password, not even a part of it", async () => {
  const secrets = ["Vinter2024!", "Fil3#Kasse", "Sommer!23"];
  const r = await readWorld((w) => {
    set(w.users, "SVC-BACKUP", { userpassword: secrets[0], unixpassword: secrets[0], description: `password: ${secrets[1]}` });
    set(w.groups, "HELPDESK", { description: `passord er ${secrets[2]}` });
  }, true);
  expect(rules(r)).toContain("medium password-description");
  const all = JSON.stringify(r);
  for (const s of secrets) for (const part of [s, s.slice(0, 5), s.slice(-5)]) expect(all).not.toContain(part);
});

it("explains the account of Entra Connect, among others that have no reason", async () => {
  const r = await readWorld((w) => {
    w.users.push(user(1180, "MSOL_4f2a91c0d3e5"));
    give(w.domains, DOMAIN, ...[sid(1180), sid(1102)].flatMap((id) => [ace(id, "GetChanges", "User"), ace(id, "GetChangesAll", "User")]));
  });
  expect(byRule(r, "dcsync")).toMatchObject({ severity: "high", description: expect.stringContaining("Microsoft Entra Connect") });
});

it("lists every group that is everyone on a computer", async () => {
  const r = await readWorld((w) => w.computers.push(computer(1204, "KIOSK01", {}, { LocalGroups: [localGroup(sid(1204), 544, [sid(513), ANYONE])] })));
  expect(r.issues).toHaveLength(1);
  expect(r.issues[0]!.affected).toEqual([`${at("AUTHENTICATED USERS")} → ${pc("KIOSK01")}`, `${at("DOMAIN USERS")} → ${pc("KIOSK01")}`]);
});

it("reads an authority whose settings aren't known", async () => {
  const r = await readWorld((w) => {
    offer(w, template(22, "VPN", { enrolleesuppliessubject: true }, { Aces: [ace(ANYONE, "Enroll")] }));
    const ca = authority(31, "NORDLYS-CA", [guid(21), guid(22)], {}, { CARegistryData: null, HttpEnrollmentEndpoints: null, Aces: null });
    w.enterprisecas = [ca];
  });
  expect(rules(r)).toEqual(["critical esc1"]);
});

it("knows a unit by what is in it", async () => {
  // A second unit with a domain controller in it, that only the unit itself knows about.
  const r = await readWorld((w) => {
    find(w.computers, "DC01").ContainedBy = null;
    w.ous.push(plain(guid(4), "OTHER CONTROLLERS", { ChildObjects: [ref(sid(1000), "Computer")], Links: [] }));
    give(w.ous, "OTHER CONTROLLERS", ace(sid(1151), "GenericAll"));
  });
  expect(byRule(r, "rights-privileged").affected).toEqual([`${at("HELPDESK")} → ${at("OTHER CONTROLLERS")}`]);
});
