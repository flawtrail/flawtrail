import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ImportResultOutput } from "@flawtrail/plugin-kit";
import { closeSandboxes } from "@flawtrail/plugin-kit/testing";
import { ace, collection, daysAgo, DOMAIN, file, find, graph, group, known, localGroup, NOT_COLLECTED, ref, sessions, sid, user, world, type World } from "./build.ts";
import { byRule, read, readWorld, rules, start } from "./plugin.ts";

// The files themselves: several, one, none, damaged, old, hostile, and the
// same again.

let plugin: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  plugin = await start();
});
afterAll(closeSandboxes);

const at = (name: string) => `${name}@${DOMAIN}`;
/** A bit of everything. */
const troubled = (w: World) => {
  Object.assign(find(w.users, "SVC-BACKUP").Properties, { hasspn: true, description: "password: Vinter2024!" });
  Object.assign(find(w.users, "ADM-KARI").Properties, { hasspn: true, pwdneverexpires: true });
  find(w.users, "ADM-KARI").Aces.push(ace(sid(1151), "ForceChangePassword"));
  find(w.groups, "HELPDESK").Aces.push(ace(sid(513), "AddMember"));
  find(w.domains, DOMAIN).Properties.machineaccountquota = 10;
  Object.assign(find(w.computers, "WS01"), { Sessions: sessions(sid(1101)), LocalGroups: [localGroup(sid(1203), 544, [sid(513)])] });
};
const TROUBLES = ["high everybody-local-admin", "high kerberoastable", "high privileged-sessions", "high rights-everybody", "high rights-privileged", "low machine-account-quota", "medium password-description", "medium privileged-passwords"];

it("asks for nothing", () => {
  expect(plugin.manifest).toMatchObject({ id: "bloodhound", permissions: [], hosts: [], settings: [] });
});

describe("recognising a file", () => {
  // What Flawtrail does (apps/web/server/utils/plugins/files.ts), after its own scanners had their turn.
  const recognise = (text: string) => {
    const head = text.slice(0, 64 * 1024);
    return plugin.manifest.importers.filter((i) => i.detect.contains.some((c) => head.includes(c))).map((i) => i.id);
  };

  it("knows every file of a collection, also an empty one", () => {
    for (const text of Object.values(collection(world()))) expect(recognise(text)).toEqual(["bloodhound"]);
    expect(recognise(file("aiacas", []))).toEqual(["bloodhound"]);
    // bloodhound.py puts a space after each colon, and some tools write lines.
    expect(recognise(JSON.stringify(JSON.parse(file("users", world().users)), null, 4))).toEqual(["bloodhound"]);
    expect(recognise(`{"data":[],"meta":{"methods":0,"type":"users","count":0, "version":5}}`)).toEqual(["bloodhound"]);
  });

  it("knows a file with a very large first object, and an old one", () => {
    const large = world((w) => {
      w.groups = [group(sid(1190), "LARGE", Array.from({ length: 5000 }, (_, i) => ref(sid(5000 + i))))];
    });
    expect(recognise(file("groups", large.groups))).toEqual(["bloodhound"]);
    expect(recognise(JSON.stringify({ users: [{ Properties: { name: "x" }, Aces: [{ PrincipalSID: "S-1-5-21-1-2-3-512" }] }], meta: { type: "users", count: 1, version: 3 } }))).toEqual(["bloodhound"]);
  });

  it("knows a graph, with and without the wrapping of the API", () => {
    const g = graph({ a: { label: at("ADA"), kind: "User" }, b: { label: at("DOMAIN ADMINS"), kind: "Group" } }, [["a", "MemberOf", "b"]]);
    for (const text of [JSON.stringify(g), JSON.stringify({ data: g }), JSON.stringify(g, null, 2)]) expect(recognise(text)).toEqual(["bloodhound"]);
  });

  it("leaves the files of other tools alone", () => {
    for (const other of [
      `{"version":"2.1.0","$schema":"https://json.schemastore.org/sarif-2.1.0.json","runs":[{"tool":{"driver":{"name":"CodeQL","rules":[{"id":"cs/ObjectIdentifier"}]}},"results":[{"message":{"text":"Uses \\"ObjectIdentifier\\" and \\"PrincipalSID\\""}}]}]}`,
      `{"template-id":"tls-version","info":{"name":"TLS version","severity":"info"},"host":"example.com","ip":"192.0.2.1","port":"443","meta":{"x":1}}`,
      `{"@programName":"ZAP","@version":"2.16","site":[{"@name":"https://example.com","alerts":[]}]}`,
      `[{"id":"SSLv2","ip":"www.example.com/192.0.2.10","port":"443","severity":"OK","finding":"not offered"}]`,
      `{"clientProblem1":[],"Invocation":"testssl.sh --jsonfile-pretty x","scanResult":[]}`,
      `{"nodes":[{"id":1,"label":"a"}],"edges":[{"source":1,"target":2}]}`,
      `{"data":[],"meta":{"page":1,"count":0}}`,
      `<?xml version="1.0"?><nmaprun scanner="nmap"/>`,
    ])
      expect(recognise(other)).toEqual([]);
  });
});

describe("the same again", () => {
  /** What decides whether a finding is new: its rule, its group and what it is about. */
  const marks = (r: ImportResultOutput) => r.issues.map((i) => [i.rule, i.group, i.affected]);

  it("gives the same, whatever the order and the names of the folders", async () => {
    const files = collection(world(troubled));
    const first = await read(files);
    expect(rules(first)).toEqual(TROUBLES);
    expect(await read(files)).toEqual(first);
    expect(await read(Object.fromEntries(Object.entries(files).reverse()))).toEqual(first);
    expect(await read(Object.fromEntries(Object.entries(files).map(([n, t], i) => [`${i % 2 ? "b" : "a"}/${n}`, t])))).toEqual(first);
    // The objects in another order too.
    const turned = world(troubled);
    for (const list of Object.values(turned)) list.reverse();
    for (const g of turned.groups) (g.Members as unknown[]).reverse();
    for (const t of Object.values(turned).flat()) t.Aces.reverse();
    expect(await read(collection(turned))).toEqual(first);
  });

  it("is the same finding in a later collection, and in one with more domains", async () => {
    const first = await readWorld(troubled);
    const later = await readWorld((w) => {
      troubled(w);
      w.users.push(user(1300, "SVC-NEW", { hasspn: true }));
    });
    const [before, after] = [byRule(first, "kerberoastable"), byRule(later, "kerberoastable")];
    expect([after.group, after.title, after.description]).toEqual([before.group, before.title, before.description]);
    expect(after.affected).toEqual([...before.affected, at("SVC-NEW")]);
    expect(later.attackPaths).toEqual(first.attackPaths);

    // A second domain in the same ZIP: the first keeps its findings, the second gets its own.
    const other = (text: string) => text.replaceAll(DOMAIN, "SOUTH.EXAMPLE").replaceAll("1111111111-2222222222-3333333333", "4444444444-5555555555-6666666666").replaceAll("00000000-0000-4000", "00000000-1111-4000");
    const files = collection(world(troubled));
    const both = await read({ ...files, ...Object.fromEntries(Object.entries(files).map(([n, t]) => [`south_${n}`, other(t)])) });
    expect(marks(both).filter(([, g]) => g === DOMAIN)).toEqual(marks(first));
    expect(marks(both).filter(([, g]) => g === "SOUTH.EXAMPLE")).toHaveLength(first.issues.length);
    expect(byRule(both, "kerberoastable").title).toMatch(/\(NORDLYS\.EXAMPLE\)$/);
  });

  it("goes by the newer file when an object is in two, and keeps what only the older one says", async () => {
    const old = world((w) => {
      Object.assign(find(w.users, "SVC-BACKUP").Properties, { hasspn: true });
      Object.assign(find(w.users, "BJORN").Properties, { dontreqpreauth: true });
    });
    const now = [user(1104, "SVC-BACKUP", { hasspn: false }), { ObjectIdentifier: sid(1203), Properties: {}, Aces: null }];
    const r = await read({ ...collection(old), "20260602120000_users.json": file("users", now.slice(0, 1)), "20260602120000_computers.json": file("computers", [{ ...now[1], Sessions: sessions(sid(1101)) }]) });
    expect(rules(r)).toEqual(["high privileged-sessions", "medium asrep-roastable"]);
    expect(byRule(r, "privileged-sessions").affected).toEqual([`${at("ADM-KARI")} on WS01.${DOMAIN}`]);
  });
});

describe("files that aren't all there", () => {
  it("says what couldn't be checked", async () => {
    const { users, domains } = world(troubled);
    const r = await read(collection({ users, domains }));
    expect(rules(r)).toEqual(["low machine-account-quota", "medium kerberoastable", "medium password-description"]);
    expect(r.warnings).toEqual([expect.stringMatching(/^Without groups: /), expect.stringMatching(/^Without computers: /), expect.stringMatching(/^Without certificate templates /), expect.stringMatching(/^Without group policies/), expect.stringContaining("only inform")].slice(0, r.warnings.length));
    expect(r.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it("reads one file by itself", async () => {
    const w = world(troubled);
    for (const type of Object.keys(w) as (keyof World)[]) {
      const r = await read(file(type, w[type]));
      expect(r.warnings.length).toBeGreaterThan(2);
      expect(r.issues.length).toBe({ users: 2, groups: 1, computers: 1, domains: 1 }[type as string] ?? 0);
    }
    // Without the groups nobody knows that HELPDESK isn't an administrator. Domain Users never is.
    const users = await read(file("users", world((x) => find(x.users, "SVC-BACKUP").Aces.push(ace(known("S-1-5-11"), "GenericAll"), ace(sid(1151), "GenericAll"))).users));
    expect(byRule(users, "rights-everybody").affected).toEqual([`${at("AUTHENTICATED USERS")} → ${at("SVC-BACKUP")}`]);
  });

  it("says when no computer answered", async () => {
    const r = await readWorld((w) => {
      for (const c of w.computers) Object.assign(c, { Sessions: NOT_COLLECTED, PrivilegedSessions: NOT_COLLECTED, RegistrySessions: NOT_COLLECTED, LocalGroups: [], SmbInfo: null, NTLMRegistryData: null });
    });
    expect(r.warnings[0]).toMatch(/^No computer answered about sessions, local administrators, SMB signing/);
  });

  it("explains empty files, and objects without an id", async () => {
    expect(await read(collection({ users: [], groups: [], computers: [], domains: [] }))).toMatchObject({ issues: [], attackPaths: [], warnings: [expect.stringContaining("nothing in these files")] });
    const r = await read(JSON.stringify({ data: [null, 3, "x", {}, { ObjectIdentifier: 5 }, { ObjectIdentifier: sid(1104) }, { ObjectIdentifier: sid(1103), Properties: null, Aces: "x", PrimaryGroupSID: 3, HasSIDHistory: [null] }], meta: { type: "users", version: 6, count: 0 } }));
    expect(r).toMatchObject({ issues: [], skipped: 5 });
    expect(r.warnings).toContain("5 objects were skipped: there is no id in it.");
  });
});

describe("versions", () => {
  it("reads 4 and 5, which have other fields for some things", async () => {
    for (const version of [4, 5]) {
      const r = await read(
        collection(
          world((w) => {
            for (const t of Object.values(w).flat()) delete t.ContainedBy;
            const ws = find(w.computers, "WS01");
            for (const f of ["SmbInfo", "NTLMRegistryData", "IsDC", "LocalGroups"]) delete ws[f];
            ws.LocalAdmins = { Collected: true, FailureReason: null, Results: [ref(sid(513), "Group")] };
            ws.RemoteDesktopUsers = { Collected: false, FailureReason: "Timeout", Results: [ref(sid(513), "Group")] };
            find(w.computers, "FILES01").AllowedToDelegate = [sid(1000)];
          }),
          version,
        ),
      );
      expect(rules(r)).toEqual(["high delegation-privileged", "high everybody-local-admin"]);
      expect(r.warnings).toHaveLength(1);
    }
  });

  it("reads a newer one with a warning, and leaves out kinds it doesn't know", async () => {
    const r = await read({ ...collection(world(troubled), 7), "20260601120000_robots.json": file("robots", [{ ObjectIdentifier: "X" }]), "20260601120000_sites.json": file("sites", [{ ObjectIdentifier: "Y" }]), "notes.json": `{"hello":"world"}` });
    expect(rules(r)).toEqual(TROUBLES);
    expect(r.warnings).toEqual(expect.arrayContaining([expect.stringContaining("_users.json has format version 7"), expect.stringContaining("doesn't know what “robots” are"), "Left out, because it isn't from BloodHound: notes.json"]));
  });

  it("refuses 3 and older, and Azure", async () => {
    const old = { users: [{ ObjectIdentifier: sid(1104), Properties: { name: at("ADA") }, Aces: [] }], meta: { type: "users", count: 1, version: 3 } };
    await expect(read(JSON.stringify(old))).rejects.toThrow(/file\.json comes from SharpHound 3 or older.*Collect again/);
    await expect(read(file("users", [], 3))).rejects.toThrow(/SharpHound 3 or older/);
    await expect(read(file("azure", []))).rejects.toThrow(/AzureHound.*only reads data about Active Directory/);
  });
});

describe("damaged and strange files", () => {
  it("says which one, and what to do", async () => {
    const files = collection(world());
    const name = "20260601120000_users.json";
    await expect(read({ ...files, [`data/${name}`]: files[name]!.slice(0, 5000), [name]: "{" })).rejects.toThrow(/20260601120000_users\.json isn't valid JSON.*Collect again.*take it out/);
    await expect(read("hello")).rejects.toThrow(/file\.json isn't valid JSON/);
    for (const other of ["{}", "[]", "null", "3", `{"data":[]}`, `{"data":[],"meta":{}}`, `{"meta":{"type":"users"}}`, `{"nodes":[],"edges":[]}`]) await expect(read(other)).rejects.toThrow(/no BloodHound data.*SharpHound/);
  });

  it("takes a byte order mark", async () => expect(rules(await read(`\ufeff${file("domains", world(troubled).domains)}`))).toEqual(["low machine-account-quota"]));

  it("keeps names harmless", async () => {
    const evil = `**x** [a](https://evil.example) \`rm\`\u001b[31m\u202egnp.exe\u200b\nnew | line ${"A".repeat(5000)}\ud800`;
    const r = await readWorld((w) => {
      troubled(w);
      for (const t of [find(w.users, "SVC-BACKUP"), find(w.groups, "HELPDESK"), find(w.computers, "WS01"), find(w.certtemplates, "USER")]) Object.assign(t.Properties, { name: evil, operatingsystem: evil });
      const d = find(w.domains, DOMAIN);
      d.Properties.name = d.Properties.domain = `*NORD*_LYS_\u202e`;
      d.Trusts = [{ TargetDomainName: evil, TrustType: "Forest", TrustDirection: "Outbound", SidFilteringEnabled: false }];
    }, true);
    expect(r.issues.length).toBeGreaterThan(8);
    const all = [...r.issues.flatMap((i) => [i.title, i.group ?? "", i.description!, ...i.affected, ...i.evidence.flatMap((e) => [e.caption, e.text!])]), ...r.warnings, ...r.attackPaths!.flatMap((p) => [p.title, p.outcome, ...p.steps.flatMap((s) => [s.title, s.text])])];
    for (const t of all) {
      expect(t).not.toMatch(/[\u0000-\u0008\u001b\u200b\u202e]/);
      expect(t.isWellFormed()).toBe(true);
    }
    for (const i of r.issues) {
      for (const a of i.affected) expect(a.length).toBeLessThanOrEqual(500);
      expect(i.description).not.toContain("*NORD*");
      for (const e of i.evidence) for (const line of e.text!.split("\n")) expect(line.length).toBeLessThan(420);
    }
  });

  it("isn't confused by names of JavaScript, or by objects that contain themselves", async () => {
    const r = await readWorld((w) => {
      const odd = user(1301, "constructor", { hasspn: true, pwdlastset: "yesterday", lastlogon: 1e300 });
      odd.ObjectIdentifier = "__proto__";
      odd.Aces.push(ace("constructor", "toString"), ace("__proto__", "GenericAll", "User"));
      w.users.push(odd);
      w.ous[1]!.ChildObjects = [ref(w.ous[1]!.ObjectIdentifier, "OU")];
      w.groups.push(group(sid(1302), "ITSELF", [ref(sid(1302), "Group")]));
      find(w.domains, DOMAIN).Trusts = [null, { TrustType: 99, TrustDirection: "Sideways", SidFilteringEnabled: false }];
    });
    expect(rules(r)).toEqual(["medium kerberoastable"]);
  });

  it("takes times in milliseconds, and doesn't trust a clock that is ahead", async () => {
    const r = await readWorld((w) => {
      Object.assign(find(w.users, "BJORN").Properties, { lastlogon: 9_999_999_999, pwdlastset: 9_999_999_999 });
      Object.assign(find(w.users, "KRBTGT").Properties, { pwdlastset: daysAgo(800) * 1000 });
    });
    expect(rules(r)).toEqual(["low krbtgt-old"]);
    expect(byRule(r, "krbtgt-old").evidence[0]!.text).toContain("2 years");
  });
});

it("lists a lot of accounts without drowning anyone", async () => {
  const r = await readWorld((w) => {
    for (let i = 0; i < 6000; i++) w.users.push(user(10_000 + i, `SVC${i}`, { hasspn: true }));
    Object.assign(find(w.users, "ADM-KARI").Properties, { hasspn: true });
  });
  const issue = byRule(r, "kerberoastable");
  expect(issue.affected).toHaveLength(5000);
  // The one that matters is first, because Flawtrail keeps the first 500.
  expect(issue.affected[0]).toBe(at("ADM-KARI"));
  expect(issue.evidence[0]!.caption).toBe("Enabled accounts with a service name (6001)");
  expect(issue.evidence[0]!.text!.split("\n")).toHaveLength(152);
  expect(issue.evidence[0]!.text).toMatch(/… 5851 more were left out\.$/);
});
