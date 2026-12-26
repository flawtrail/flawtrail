import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes } from "@flawtrail/plugin-kit/testing";
import { ace, DOMAIN, find, graph, group, guid, known, localGroup, ref, sessions, sid, template, user, type World } from "./build.ts";
import { byRule, path, read, readWorld, rules } from "./plugin.ts";

// Attack paths: from the graph someone exported, and from the files of a
// collector.

afterAll(closeSandboxes);
const at = (name: string) => `${name}@${DOMAIN}`;
const titles = (p: { steps: { title: string }[] }) => p.steps.map((s) => s.title);
const give = (list: World[keyof World], name: string, ...aces: unknown[]) => find(list, name).Aces.push(...aces);

describe("a graph from BloodHound", () => {
  const NODES = {
    ada: { label: at("ADA"), kind: "User", id: sid(1102), owned: true },
    helpdesk: { label: at("HELPDESK"), kind: "Group", id: sid(1151) },
    svc: { label: at("SVC-BACKUP"), kind: "User", id: sid(1104) },
    files: { label: `FILES01.${DOMAIN}`, kind: "Computer", id: sid(1202) },
    kari: { label: at("ADM-KARI"), kind: "User", id: sid(1101), tierZero: true },
    admins: { label: at("DOMAIN ADMINS"), kind: "Group", id: sid(512), tierZero: true },
    domain: { label: DOMAIN, kind: "Domain", id: "S-1-5-21-1111111111-2222222222-3333333333", tierZero: true },
  };
  const WAY: [string, string, string][] = [["ada", "MemberOf", "helpdesk"], ["helpdesk", "ForceChangePassword", "svc"], ["svc", "AdminTo", "files"], ["files", "HasSession", "kari"], ["kari", "MemberOf", "admins"]];

  it("becomes a story with the findings behind it", async () => {
    const r = await read(JSON.stringify(graph(NODES, WAY)));
    expect(rules(r)).toEqual(["high privileged-sessions", "medium rights-on-path", "medium user-local-admin"]);
    expect(byRule(r, "privileged-sessions").affected).toEqual([`${at("ADM-KARI")} on FILES01.${DOMAIN}`]);
    expect(byRule(r, "rights-on-path").affected).toEqual([`${at("HELPDESK")} → ${at("SVC-BACKUP")}`]);
    expect(byRule(r, "user-local-admin").affected).toEqual([`${at("SVC-BACKUP")} → FILES01.${DOMAIN}`]);
    expect(r.attackPaths).toHaveLength(1);
    const p = path(r);
    expect(p).toMatchObject({ title: "From ADA to DOMAIN ADMINS through SVC-BACKUP", severity: "critical", outcome: `Full control of ${DOMAIN}: every account, every computer and all data in it.` });
    expect(titles(p)).toEqual(["ADA is a member of HELPDESK", "HELPDESK can reset the password of SVC-BACKUP", "SVC-BACKUP is administrator on FILES01", "ADM-KARI is signed in to FILES01", "ADM-KARI is a member of DOMAIN ADMINS"]);
    expect(p.steps.map((s) => s.issue?.rule)).toEqual([undefined, "rights-on-path", "user-local-admin", "privileged-sessions", undefined]);
    expect(p.steps[1]!.issue!.group).toBe(DOMAIN);
    expect(p.steps[0]!.text).toMatch(/marked as owned.*Members have every right.*Going by BloodHound's data/);
    for (const s of p.steps) expect(s.text.length).toBeGreaterThan(30);
  });

  it("is the same in the wrapping of the API, and in another order", async () => {
    const g = graph(NODES, WAY);
    const first = await read(JSON.stringify(g));
    expect(await read(JSON.stringify({ data: { ...g, node_keys: ["name"], edge_keys: [] } }))).toEqual(first);
    expect(await read(JSON.stringify({ nodes: Object.fromEntries(Object.entries(g.nodes).reverse()), edges: g.edges.toReversed() }))).toEqual(first);
  });

  it("goes the shortest way, and doesn't take detours or go against an edge", async () => {
    // ADA has FILES01 already, so a group that has it too is a detour. The way over SVC-BACKUP is another one.
    const r = await read(JSON.stringify(graph({ ...NODES, team: { label: at("TEAM"), kind: "Group" } }, [...WAY, ["ada", "GenericAll", "files"], ["ada", "GenericWrite", "files"], ["ada", "MemberOf", "team"], ["team", "GenericAll", "files"], ["admins", "GenericAll", "ada"], ["helpdesk", "GenericAll", "ada"]])));
    expect(r.attackPaths!.map((p) => p.title)).toEqual(["From ADA to DOMAIN ADMINS through FILES01", "From ADA to DOMAIN ADMINS through SVC-BACKUP"]);
    expect(titles(path(r))[0]).toBe("ADA has full control of FILES01");
    // Both rights are named, on one line.
    expect(byRule(r, "rights-on-path").evidence[0]!.text).toContain("GenericAll, GenericWrite");
  });

  it("ends at the domain when that is there, and says who can copy it", async () => {
    const r = await read(JSON.stringify(graph(NODES, [["ada", "GenericAll", "svc"], ["svc", "GetChanges", "domain"], ["svc", "DCSync", "domain"]])));
    expect(path(r).title).toBe(`From ADA to control of ${DOMAIN} through SVC-BACKUP`);
    expect(titles(path(r))[1]).toBe(`SVC-BACKUP can copy all password hashes of ${DOMAIN}`);
    expect(rules(r)).toEqual(["high dcsync", "medium rights-on-path"]);
  });

  it("starts where nothing leads to when nobody is owned, and ends where the graph does when nothing is tier zero", async () => {
    const plain = Object.fromEntries(Object.entries(NODES).map(([k, n]) => [k, { label: n.label, kind: n.kind }]));
    const r = await read(JSON.stringify(graph(plain, WAY.slice(0, 3))));
    expect(path(r)).toMatchObject({ title: "From ADA to FILES01 through SVC-BACKUP", severity: "medium", outcome: expect.stringMatching(/^Control of FILES01\./) });
    expect(r.warnings[0]).toMatch(/Nothing in file\.json is marked as tier zero/);
    const unreachable = await read(JSON.stringify(graph({ ...NODES, bjorn: { label: at("BJORN"), kind: "User" } }, [["bjorn", "GenericAll", "kari"], ["kari", "MemberOf", "admins"], ["kari", "MemberOf", "ada"]])));
    expect(path(unreachable).title).toBe("From BJORN to DOMAIN ADMINS through ADM-KARI");
    expect(unreachable.warnings[0]).toMatch(/Nothing marked as owned/);
  });

  it("proposes a handful, without repeating the same one for every member", async () => {
    const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`u${i}`, { label: at(`USER${String(i).padStart(2, "0")}`), kind: "User" }]));
    const members = await read(JSON.stringify(graph({ ...many, ...NODES, ada: { ...NODES.ada, owned: false } }, [...Object.keys(many).map((k): [string, string, string] => [k, "MemberOf", "helpdesk"]), ["helpdesk", "GenericAll", "kari"], ["kari", "MemberOf", "admins"]])));
    expect(members.attackPaths!.map((p) => p.title)).toEqual(["From USER00 to DOMAIN ADMINS through ADM-KARI"]);
    const each = await read(JSON.stringify(graph({ ...many, ...NODES }, [...Object.keys(many).map((k): [string, string, string] => [k, "GenericAll", "admins"])])));
    expect(each.attackPaths).toHaveLength(5);
    expect(byRule(each, "rights-privileged").affected).toHaveLength(50);
  });

  it("knows everyone by the id, and gives them the worst severity", async () => {
    const r = await read(
      JSON.stringify(
        graph({ ...NODES, all: { label: at("DOMAIN USERS"), kind: "Group", id: sid(513) }, dc: { label: `DC01.${DOMAIN}`, kind: "Computer", id: sid(1000), tierZero: true } }, [
          ["all", "ADCSESC1", "domain"], ["all", "AdminTo", "files"], ["all", "MemberOf", "admins"], ["all", "CanRDP", "dc"], ["all", "WriteDacl", "domain"], ["files", "CoerceToTGT", "domain"], ["files", "HasSession", "kari"], ["kari", "MemberOf", "admins"], ["all", "CoerceAndRelayNTLMToSMB", "files"],
          ["dc", "DCSync", "domain"], ["svc", "AllowedToDelegate", "dc"],
        ]),
      ),
    );
    expect(rules(r)).toEqual(["critical esc1", "critical everybody-privileged", "critical rights-everybody", "high delegation-privileged", "high everybody-local-admin", "high everybody-remote-access", "high privileged-sessions", "high unconstrained-delegation", "medium smb-signing"]);
    expect(byRule(r, "esc1").affected).toEqual([`${at("DOMAIN USERS")} → ${DOMAIN}`]);
  });

  // Each kind of edge that is a weakness, from an ordinary account and from an administrator.
  it.each([
    ["ADCSESC1", "domain", "high esc1"],
    ["ADCSESC3", "domain", "high esc3"],
    ["ADCSESC4", "domain", "high esc4"],
    ["ADCSESC6a", "domain", "high esc6"],
    ["ADCSESC9a", "domain", "high esc9"],
    ["ADCSESC10b", "domain", "high esc10"],
    ["ADCSESC13", "admins", "high esc13"],
    ["CoerceAndRelayNTLMToADCS", "dc", "high esc8"],
    ["CoerceAndRelayNTLMToLDAP", "dc", "high ldap-relay"],
    ["CoerceAndRelayNTLMToLDAPS", "dc", "high ldap-relay"],
    ["CoerceAndRelayNTLMToSMB", "dc", "high smb-signing"],
    ["DCSync", "domain", "high dcsync"],
    ["AllExtendedRights", "domain", "high dcsync"],
    ["WriteDacl", "domain", "high rights-privileged"],
    ["GenericAll", "template", "high esc4"],
    ["ManageCA", "ca", "high ca-managers"],
    ["HasSIDHistory", "admins", "high sid-history"],
    ["AllowedToAct", "dc", "high rbcd"],
    ["AllowedToDelegate", "dc", "high delegation-privileged"],
    ["AdminTo", "dc", "high user-local-admin"],
    ["ReadGMSAPassword", "kari", "high rights-privileged"],
  ])("knows the weakness behind %s", async (kind, to, found) => {
    const nodes = { ...NODES, dc: { label: `DC01.${DOMAIN}`, kind: "Computer", id: sid(1000), tierZero: true }, template: { label: at("VPN"), kind: "CertTemplate", tierZero: true }, ca: { label: at("NORDLYS-CA"), kind: "EnterpriseCA", tierZero: true } };
    const r = await read(JSON.stringify(graph(nodes, [["ada", kind, to]])));
    expect(rules(r)).toEqual([found]);
    expect(path(r).steps).toMatchObject([{ title: expect.stringContaining("ADA"), issue: { rule: found.split(" ")[1], group: DOMAIN } }]);
    expect(path(r).steps[0]!.title).not.toContain(kind);
    // An administrator may do all of that.
    if (!kind.startsWith("Coerce")) expect((await read(JSON.stringify(graph(nodes, [["ada", "MemberOf", "helpdesk"], ["kari", kind, to === "kari" ? "admins" : to]])))).issues).toEqual([]);
  });

  it("finds nothing wrong with what administrators may do", async () => {
    const r = await read(JSON.stringify(graph(NODES, [["kari", "GenericAll", "domain"], ["kari", "AdminTo", "files"], ["admins", "GenericAll", "svc"], ["admins", "DCSync", "domain"]])));
    expect(r.issues).toEqual([]);
  });

  it("says which rights it left out, and why there is no path", async () => {
    const aside = await read(JSON.stringify(graph({ ...NODES, other: { label: at("OTHER"), kind: "User" } }, [...WAY, ["files", "GenericAll", "other"]])));
    expect(aside).toMatchObject({ skipped: 1, warnings: [expect.stringContaining("1 right was left out")] });
    expect((await read(JSON.stringify(graph(NODES, [])))).warnings).toEqual([expect.stringContaining("no edges")]);
    expect((await read(JSON.stringify(graph(NODES, [["svc", "GetChanges", "domain"]])))).warnings).toEqual([expect.stringContaining("nothing in it that lets")]);
    const circle = await read(JSON.stringify(graph({ a: NODES.svc, b: NODES.helpdesk }, [["a", "GenericAll", "b"], ["b", "GenericAll", "a"]])));
    expect(circle.attackPaths).toEqual([]);
    expect(rules(circle)).toEqual(["medium rights-on-path"]);
  });

  it("tells of steps it doesn't know, and of hostile names and broken edges", async () => {
    const evil = `**x**\u202e\u001b[31m\n${"A".repeat(4000)}@${DOMAIN}`;
    const g = graph({ ...NODES, ada: { ...NODES.ada, label: evil } }, [["ada", "BrandNewEdge", "svc"], ["svc", "toString", "kari"], ["kari", "MemberOf", "admins"]]);
    const r = await read(JSON.stringify({ ...g, nodes: { ...g.nodes, x: null, y: {} }, edges: [...g.edges, null, {}, { source: "x", target: "nowhere", kind: "GenericAll" }] }));
    expect(titles(path(r))[1]).toBe("SVC-BACKUP can reach ADM-KARI (toString)");
    for (const p of r.attackPaths!) for (const t of [p.title, ...p.steps.flatMap((s) => [s.title, s.text])]) expect(t).not.toMatch(/[\u0000-\u001f\u202e]/);
  });

  it("goes into the same findings as a collection", async () => {
    const collected = await readWorld((w) => {
      give(w.users, "ADM-KARI", ace(sid(1151), "GenericAll"));
      give(w.domains, DOMAIN, ace(sid(1104), "GetChanges", "User"), ace(sid(1104), "GetChangesAll", "User"));
      Object.assign(find(w.computers, "FILES01"), { Sessions: sessions(sid(1101)), LocalGroups: [localGroup(sid(1202), 544, [sid(513)])] });
      Object.assign(find(w.computers, "FILES01").Properties, { unconstraineddelegation: true });
    });
    const drawn = await read(JSON.stringify(graph({ ...NODES, all: { label: at("DOMAIN USERS"), kind: "Group", id: sid(513) } }, [["helpdesk", "GenericAll", "kari"], ["svc", "DCSync", "domain"], ["all", "AdminTo", "files"], ["files", "HasSession", "kari"], ["files", "CoerceToTGT", "domain"], ["kari", "GenericAll", "domain"], ["ada", "MemberOf", "helpdesk"], ["ada", "MemberOf", "all"], ["ada", "GenericAll", "svc"]])));
    for (const rule of ["rights-privileged", "dcsync", "everybody-local-admin", "privileged-sessions", "unconstrained-delegation"]) {
      const [a, b] = [byRule(collected, rule), byRule(drawn, rule)];
      expect([b.group, b.title, b.affected]).toEqual([a.group, a.title, a.affected]);
    }
  });
});

describe("paths from the files of a collector", () => {
  it("lead from everyone to control of the domain", async () => {
    const r = await readWorld((w) => {
      give(w.groups, "HELPDESK", ace(sid(513), "AddMember"));
      give(w.users, "SVC-BACKUP", ace(sid(1151), "ForceChangePassword"));
      find(w.computers, "FILES01").LocalGroups = [localGroup(sid(1202), 544, [sid(1104)])];
      find(w.computers, "FILES01").Sessions = sessions(sid(1101));
    });
    expect(r.attackPaths).toHaveLength(1);
    expect(path(r)).toMatchObject({ title: "From DOMAIN USERS to DOMAIN ADMINS through HELPDESK", severity: "critical" });
    expect(titles(path(r))).toEqual(["DOMAIN USERS can add members to HELPDESK", "HELPDESK can reset the password of SVC-BACKUP", "SVC-BACKUP is administrator on FILES01", "ADM-KARI is signed in to FILES01", "ADM-KARI is a member of TIER0-PEOPLE", "TIER0-PEOPLE is a member of DOMAIN ADMINS"]);
    expect(path(r).steps.map((s) => s.issue)).toEqual([...["rights-everybody", "rights-on-path", "user-local-admin", "privileged-sessions"].map((rule) => ({ rule, group: DOMAIN })), undefined, undefined]);
    // The two that only matter because of where they lead.
    expect(rules(r)).toEqual(["high privileged-sessions", "high rights-everybody", "medium rights-on-path", "medium user-local-admin"]);
  });

  const cases: [name: string, change: (w: World) => void, steps: string[]][] = [
    ["a certificate", (w) => {
      w.certtemplates.push(template(22, "VPN", { enrolleesuppliessubject: true }, { Aces: [ace(known("S-1-5-11"), "Enroll")] }));
      (find(w.enterprisecas, "NORDLYS-CA").EnabledCertTemplates as unknown[]).push(ref(guid(22)));
    }, [`AUTHENTICATED USERS can get a certificate in the name of an administrator, and take over ${DOMAIN}`]],
    ["copying the hashes", (w) => give(w.domains, DOMAIN, ace(known("S-1-5-11"), "GetChanges"), ace(sid(513), "GetChangesAll")), [`DOMAIN USERS can copy all password hashes of ${DOMAIN}`]],
    ["a policy for the domain controllers", (w) => give(w.gpos, "DEFAULT DOMAIN CONTROLLERS POLICY", ace(sid(513), "WriteDacl")), ["DOMAIN USERS can change the rights on DEFAULT DOMAIN CONTROLLERS POLICY", "The policy DEFAULT DOMAIN CONTROLLERS POLICY applies to DC01", `DC01 is a domain controller of ${DOMAIN}`]],
    ["the unit of the domain controllers", (w) => give(w.ous, "DOMAIN CONTROLLERS", ace(sid(513), "GenericAll")), ["DOMAIN USERS has full control of DOMAIN CONTROLLERS", "DC01 is in DOMAIN CONTROLLERS", `DC01 is a domain controller of ${DOMAIN}`]],
    ["a privileged group", (w) => void (find(w.groups, "TIER0-PEOPLE").Members = [ref(sid(513), "Group")]), ["DOMAIN USERS is a member of TIER0-PEOPLE", "TIER0-PEOPLE is a member of DOMAIN ADMINS"]],
    ["delegation", (w) => void (find(w.computers, "DC01").AllowedToAct = [ref(sid(515), "Group")]), ["DOMAIN COMPUTERS may act as other users on DC01", `DC01 is a domain controller of ${DOMAIN}`]],
    ["the password that LAPS keeps", (w) => {
      give(w.computers, "FILES01", ace(sid(513), "ReadLAPSPassword"));
      find(w.computers, "FILES01").Sessions = sessions(sid(1101));
    }, ["DOMAIN USERS can read the local administrator password of FILES01", "ADM-KARI is signed in to FILES01", "ADM-KARI is a member of TIER0-PEOPLE", "TIER0-PEOPLE is a member of DOMAIN ADMINS"]],
  ];
  it.each(cases)("go through %s", async (_name, change, steps) => {
    const r = await readWorld(change);
    expect(titles(path(r))).toEqual(steps);
    // Every step that has a finding behind it points at one that is there.
    const there = new Set(r.issues.map((i) => JSON.stringify([i.rule, i.group])));
    const linked = path(r).steps.flatMap((s) => (s.issue ? [JSON.stringify([s.issue.rule, s.issue.group])] : []));
    expect(linked.length).toBeGreaterThan(0);
    for (const l of linked) expect(there).toContain(l);
  });

  it("aren't made up", async () => {
    const none: ((w: World) => void)[] = [
      // Guessing a password isn't a step, and neither is a desktop.
      (w) => give(w.users, "ADM-KARI", ace(sid(513), "WriteSPN")),
      (w) => void (find(w.computers, "DC01").LocalGroups = [localGroup(sid(1000), 555, [sid(513)])]),
      // No password to read, a disabled account on the way, a right that belongs to an administrator.
      (w) => {
        give(w.computers, "DC01", ace(sid(513), "ReadLAPSPassword"));
        find(w.users, "OLD-INTERN").Aces.push(ace(sid(513), "GenericAll"));
        find(w.groups, "TIER0-PEOPLE").Members = [ref(sid(1105))];
      },
      (w) => give(w.users, "ADM-KARI", ace(sid(1151), "GenericAll")),
    ];
    for (const change of none) expect((await readWorld(change)).attackPaths).toEqual([]);
  });

  it("are three at most, and one for each way", async () => {
    const r = await readWorld((w) => {
      for (let i = 0; i < 40; i++) {
        w.users.push(user(2000 + i, `ADM${String(i).padStart(2, "0")}`, {}, { Aces: [ace(sid(513), "GenericAll")] }));
        (find(w.groups, "DOMAIN ADMINS").Members as unknown[]).push(ref(sid(2000 + i)));
      }
    });
    expect(r.attackPaths!.map((p) => p.title)).toEqual(["From DOMAIN USERS to DOMAIN ADMINS through ADM00"]);
    const several = await readWorld((w) => {
      give(w.domains, DOMAIN, ace(sid(513), "WriteDacl"), ace(sid(515), "GenericAll"));
      give(w.users, "ADM-KARI", ace(sid(513), "GenericAll"));
      give(w.gpos, "DEFAULT DOMAIN CONTROLLERS POLICY", ace(sid(513), "GenericAll"));
      give(w.groups, "ENTERPRISE ADMINS", ace(sid(513), "AddMember"));
    });
    expect(several.attackPaths).toHaveLength(3);
    expect(several.attackPaths!.map((p) => p.steps.length)).toEqual([1, 1, 1]);
  });

  it("stop at eight steps", async () => {
    const chain = (length: number) => (w: World) => {
      for (let i = 0; i < length; i++) w.groups.push(group(sid(1400 + i), `CHAIN${i}`, [], { Aces: [ace(i ? sid(1400 + i - 1) : sid(513), "AddMember")] }));
      give(w.groups, "DOMAIN ADMINS", ace(sid(1400 + length - 1), "AddMember"));
    };
    expect(path(await readWorld(chain(7))).steps).toHaveLength(8);
    expect((await readWorld(chain(8))).attackPaths).toEqual([]);
  });
});
