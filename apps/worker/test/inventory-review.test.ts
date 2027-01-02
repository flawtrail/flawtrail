import { beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, answersTo, byHand, decide, decideAll, doubtGiven, give as giveFrom, givingOf, savePolicy, sourceFor, standings, takeIn, type Decision, type Delivery, type Source } from "@flawtrail/db/inventory";
import type { AssetReport, SourceKind, SourceRules } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// What waits for somebody to decide, and what each answer does, against a real PostgreSQL in a database of its own.

await testDatabase("_inv_review_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const trusted: Partial<SourceRules> = { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" };
const asks: Partial<SourceRules> = { customers: ["*"], creates: "review", sees: "review", exposure: "review", tags: "review", others: "review" };
/** The n-th of the last forty days. */
const at = (n: number) => `${new Date(Date.now() - (40 - n) * 86_400_000).toISOString().slice(0, 10)}T10:00:00Z`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("reviewing what sources suggest", () => {
  let aster: string;
  let by: { byId: string };
  let agent: Source;
  let nmap: Source;
  const source = (key: string, kind: SourceKind, rules: Partial<SourceRules>) => sourceFor(db, kind, key, key, rules);
  const give = (s: Source, assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: s, customerId: aster, assets, observedAt: new Date(at(1)), ...more });
  const byPerson = async (assets: AssetReport[]) => give(await byHand(db), assets, { held: true, byId: by.byId, observedAt: undefined });
  const asset = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key, mergedIntoId: null }).first());
  const open = () => db.InventoryProposal.where({ state: "open" }).orderBy([(p) => p.what.asc(), (p) => p.createdAt.asc()]).all();
  const one = async (what: string) => there((await open()).find((p) => p.what === what));
  const answer = async (what: string, d: Decision) => decide(db, await one(what), d, by);
  const state = async (id: string) => (await db.InventoryProposal.first({ id }))?.state;
  const PORTAL = "10.42.16.24";

  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    const tester = await db.Role.create({ key: "tester", name: "Tester", permissions: [] });
    by = { byId: (await db.User.create({ email: "kari@flawtrail.example", name: "Kari Nes", kind: "human", role: (r) => r.connect({ id: tester.id }) })).id };
    agent = await source("agent:a", "agent", asks);
    nmap = await source("import:nmap", "import", trusted);
  });

  it("adds a new asset with all that was said about it, or leaves it out for good", async () => {
    const report: AssetReport[] = [
      { type: "ip", value: PORTAL, hostname: "portal-01", tags: ["Production"], observedAt: at(5), services: [{ port: 443, product: "nginx" }], exposure: [{ level: "internal" }] },
      { type: "ip", value: "10.42.16.25", hostname: "printer" },
    ];
    await give(agent, report);
    expect((await open()).map((p) => [p.what, p.kind, p.reason])).toEqual([[PORTAL, "new", "not_trusted"], ["10.42.16.25", "new", "not_trusted"]]);
    const p = await one(PORTAL);
    expect(answersTo(p)).toEqual(["accept", "asset", "dismiss"]);
    // One of them is here by now. That says nothing about the other.
    await give(nmap, [{ type: "ip", value: "10.42.16.25" }]);
    expect([...(await standings(db, await open())).values()].map((s) => s.asset?.key ?? null)).toEqual([null, "10.42.16.25"]);
    await db.InventoryAsset.where({ key: "10.42.16.25" }).deleteAndCount();
    const done = await answer(PORTAL, { do: "accept" });
    const a = await asset(PORTAL);
    expect(done).toEqual({ id: p.id, state: "accepted", assetId: a.id });
    expect(a).toMatchObject({ hostname: "portal-01", tags: ["Production"], exposure: "internal", lastSeenAt: new Date(at(5)) });
    expect(await count(db.InventoryService.where({ assetId: a.id, port: 443 }))).toBe(1);
    expect(await db.InventoryProposal.first({ id: p.id })).toMatchObject({ state: "accepted", decidedById: by.byId });
    // History says who told us and who agreed.
    expect(await db.InventoryChange.where({ assetId: a.id, kind: "created" }).first()).toMatchObject({ sourceId: agent.id, byId: by.byId });

    await answer("10.42.16.25", { do: "dismiss" });
    expect((await give(agent, report)).counts).toMatchObject({ review: 0 });
    expect(await open()).toEqual([]);
    expect(await count(db.InventoryAsset)).toBe(1);
  });

  it("refuses what was answered already, what changed since, and what isn't an answer", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01", observedAt: at(2) }]);
    await give(agent, [{ type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(4) }]);
    const p = await one("hostname");
    const { mark } = (await standings(db, [p])).get(p.id)!;
    await expect(decide(db, p, { do: "network", spaceId: "x" }, by)).rejects.toMatchObject({ code: "notThis" });
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01b", observedAt: at(3) }]);
    await expect(decide(db, p, { do: "accept" }, by, mark)).rejects.toMatchObject({ code: "changed" });
    expect(await state(p.id)).toBe("open");
    const twice = await Promise.allSettled([decide(db, p, { do: "accept" }, by), decide(db, p, { do: "keep" }, by)]);
    expect(twice.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(twice.find((x) => x.status === "rejected")).toMatchObject({ reason: { code: "decided" } });
    await expect(decide(db, "nothing", { do: "accept" }, by)).rejects.toMatchObject({ code: "gone" });
  });

  it("puts away a question that answered itself", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01", observedAt: at(2) }]);
    await give(agent, [{ type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(3) }]);
    const p = await one("hostname");
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(4) }]);
    expect((await standings(db, [p])).get(p.id)).toMatchObject({ over: true, now: "web-01" });
    expect(await decide(db, p, { do: "accept" }, by)).toMatchObject({ state: "outdated" });
    expect(await state(p.id)).toBe("outdated");
    // A newer word of the same source takes the place of the one before, also when nobody has to be asked about it.
    await give(agent, [{ type: "ip", value: PORTAL, hostname: "web-02", observedAt: at(5) }]);
    const second = await one("hostname");
    await give(agent, [{ type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(6) }]);
    expect(await state(second.id)).toBe("outdated");
    // And a new asset isn't a question once it is here.
    await give(agent, [{ type: "ip", value: "10.42.16.30", hostname: "db" }]);
    const asset30 = await one("10.42.16.30");
    await give(nmap, [{ type: "ip", value: "10.42.16.30" }]);
    expect(await state(asset30.id)).toBe("open");
    await give(agent, [{ type: "ip", value: "10.42.16.30", hostname: "db", observedAt: at(2) }]);
    expect(await state(asset30.id)).toBe("outdated");
    expect((await open()).map((x) => x.what)).toEqual(["hostname"]);
  });

  it("makes a value count that somebody accepted, whoever said something else", async () => {
    const [platform, experience] = await Promise.all(["Platform", "Customer experience"].map((name) => db.Group.create({ name })));
    const cmdb = await source("plugin:cmdb", "plugin", { ...trusted, leads: ["environment"] });
    await give(cmdb, [{ type: "ip", value: PORTAL, environment: "Production", team: "Platform", observedAt: at(2) }]);
    const a = await asset(PORTAL);
    const team = async () => (await db.InventoryContact.where({ assetId: a.id, field: "support_team" }).all()).map((c) => c.groupId);
    // Somebody holds the team, and the CMDB says it is another one.
    await byPerson([{ type: "ip", value: PORTAL, team: { group: "Platform" } }]);
    await give(cmdb, [{ type: "ip", value: PORTAL, team: "Customer experience", observedAt: at(3) }]);
    const conflict = await one("support_team");
    expect(conflict).toMatchObject({ kind: "value", reason: "conflict" });
    expect((await standings(db, [conflict])).get(conflict.id)).toMatchObject({ now: [{ group: platform!.id }], from: { held: true, byId: by.byId } });
    await answer("support_team", { do: "accept" });
    expect(await team()).toEqual([experience!.id]);
    expect(await db.InventoryChange.where({ assetId: a.id, what: "support_team" }).orderBy((c) => c.at.desc()).first()).toMatchObject({ before: [{ group: platform!.id }], after: [{ group: experience!.id }], byId: by.byId });
    // From then on the CMDB decides again.
    await give(cmdb, [{ type: "ip", value: PORTAL, team: "Platform", observedAt: at(4) }]);
    expect(await team()).toEqual([platform!.id]);

    // The CMDB leads for the environment, so what an agent says would lose. Somebody accepts it all the same.
    await give(agent, [{ type: "ip", value: PORTAL, environment: "Staging", observedAt: at(5) }]);
    await answer("environment", { do: "accept" });
    expect((await asset(PORTAL)).environment).toBe("Staging");
    expect((await db.InventoryFact.where({ assetId: a.id, field: "environment", held: true }).first())?.byId).toBe(by.byId);
  });

  it("keeps what is here, and takes another value that somebody writes", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01", os: "Debian", observedAt: at(2) }]);
    const report: AssetReport[] = [{ type: "ip", value: PORTAL, hostname: "web-01", os: "Ubuntu", tags: ["Office"], observedAt: at(3) }];
    await give(agent, report);
    expect((await open()).map((p) => p.what)).toEqual(["hostname", "os", "tags"]);
    await answer("hostname", { do: "keep" });
    await answer("os", { do: "correct", value: "Debian 13" });
    await answer("tags", { do: "correct", value: ["DMZ"] });
    const a = await asset(PORTAL);
    expect(a).toMatchObject({ hostname: "portal-01", os: "Debian 13", tags: ["DMZ"] });
    // None of it comes back when the agent says the same again.
    expect((await give(agent, [{ ...report[0]!, observedAt: new Date().toISOString() }])).counts.review).toBe(0);
    expect(await open()).toEqual([]);
    expect(await count(db.InventoryProposal.where({ state: "corrected" }))).toBe(2);

    await give(agent, [{ type: "ip", value: PORTAL, environment: "Staging", observedAt: at(4) }]);
    await expect(answer("environment", { do: "correct", value: "On the moon" })).rejects.toMatchObject({ code: "failed" });
    expect((await asset(PORTAL)).environment).toBe("");
    // A tag that somebody took off comes back when somebody accepts it.
    await give(agent, [{ type: "ip", value: PORTAL, tags: ["CI"], observedAt: at(5) }]);
    await answer("tags", { do: "accept" });
    expect((await asset(PORTAL)).tags).toEqual(["CI", "DMZ"]);
  });

  it("asks who somebody is, and knows it the next time", async () => {
    const orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    const [platform, theirs] = [await db.Group.create({ name: "Platform", customerId: aster }), await db.Group.create({ name: "Platform", customerId: orbit })];
    const cmdb = await source("plugin:cmdb", "plugin", trusted);
    const report = (n: number, team = "Plattform"): AssetReport[] => [{ type: "ip", value: PORTAL, team, observedAt: at(n) }, { type: "ip", value: "10.42.16.25", team, observedAt: at(n) }];
    await give(cmdb, report(2));
    const [first, second] = await open();
    expect(first).toMatchObject({ reason: "person_unknown", suggested: [{ name: "Plattform" }] });
    expect(answersTo(first!)).toContain("match");
    await expect(decide(db, first!, { do: "match", people: [{ name: "Plattform", group: theirs.id }] }, by)).rejects.toMatchObject({ code: "failed" });
    await decide(db, first!, { do: "match", people: [{ name: "Plattform", group: platform.id }], remember: true }, by);
    const team = async (key: string) => (await db.InventoryContact.where({ assetId: (await asset(key)).id, field: "support_team" }).all()).map((c) => c.groupId ?? c.name);
    const [a, b] = [first!, second!].map((p) => p.assetId === first!.assetId);
    expect([a, b]).toEqual([true, false]);
    expect((await db.InventorySource.first({ id: cmdb.id }))?.mapping).toMatchObject({ people: [{ name: "Plattform", groupId: platform.id }] });
    // The same word at another customer is somebody else, and both are remembered.
    await give(cmdb, report(2), { customerId: orbit });
    const other = there(await db.InventoryProposal.where({ customerId: orbit, state: "open" }).first());
    await decide(db, other, { do: "match", people: [{ name: "Plattform", group: theirs.id }], remember: true }, by);

    await give(await source("plugin:cmdb", "plugin", trusted), report(3, "PLATTFORM"));
    expect([await team(PORTAL), await team("10.42.16.25")]).toEqual([[platform.id], [platform.id]]);
    // Nobody has to say it for the second one any more.
    expect(await count(db.InventoryProposal.where({ customerId: aster, state: "open" }))).toBe(0);
    expect(await count(db.User)).toBe(1);
  });

  it("chooses the network of an address that is in several, and remembers it", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, network: "Oslo", hostname: "portal-01" }, { type: "ip", value: PORTAL, network: "Bergen", hostname: "camera" }]);
    const report = (n: number): AssetReport[] => [{ type: "ip", value: PORTAL, os: "Debian", observedAt: at(n) }];
    await give(nmap, report(3));
    const p = await one(PORTAL);
    expect(p).toMatchObject({ kind: "new", reason: "ambiguous" });
    const { networks } = (await standings(db, [p])).get(p.id)!;
    expect(networks.map((n) => [n.name, n.asset?.hostname])).toEqual([["Oslo", "portal-01"], ["Bergen", "camera"]]);
    await expect(decide(db, p, { do: "accept" }, by)).rejects.toMatchObject({ code: "notThis" });
    const done = await decide(db, p, { do: "network", spaceId: networks[1]!.id }, by);
    expect(await db.InventoryAsset.first({ id: done.assetId! })).toMatchObject({ hostname: "camera", os: "Debian" });
    const next = await give(nmap, report(4));
    expect(next.results[0]).toMatchObject({ assetId: done.assetId, result: "unchanged" });
  });

  it("adds a domain with the names below it that were seen before", async () => {
    await give(nmap, [{ type: "ip", value: "203.0.113.9", names: ["www.aster.example", "shop.aster.example"], observedAt: at(3) }, { type: "ip", value: PORTAL, network: "Oslo", names: ["www.aster.example"], observedAt: at(4) }]);
    const p = await one("aster.example");
    expect(p).toMatchObject({ kind: "new", reason: "incomplete", current: { seenAs: expect.stringContaining("aster.example"), on: expect.any(String) } });
    await decide(db, p, { do: "accept" }, by);
    const names = await db.InventoryAsset.where({ type: "domain" }).orderBy((a) => a.key.asc()).include("relationsFrom", (r) => r.include("to")).all();
    expect(names.map((n) => [n.key, n.relationsFrom.map((r) => r.to?.key).sort()])).toEqual([["aster.example", []], ["shop.aster.example", ["203.0.113.9"]], ["www.aster.example", [PORTAL, "203.0.113.9"]]]);
    // Another domain comes with its own delivery. Then nobody has to be asked about it.
    await give(nmap, [{ type: "ip", value: "203.0.113.10", names: ["www.aster-shop.example"] }]);
    const shop = await one("aster-shop.example");
    await give(nmap, [{ type: "domain", value: "aster-shop.example" }]);
    expect(await state(shop.id)).toBe("outdated");
  });

  it("doesn't ask about the domain of a hosting company, whose names are only counted", async () => {
    await give(nmap, [
      { type: "ip", value: "203.0.113.14", names: ["vps1040216.harbour.example", "static.14.113.0.203.quay.example", "203-0-113-14.pier.example", "cb00710e.dock.example"], observedAt: at(3) },
      { type: "ip", value: "203.0.113.15", names: ["web-2026.aster.example"], observedAt: at(3) },
    ]);
    expect((await db.InventoryProposal.where({ reason: "incomplete" }).all()).map((p) => p.what)).toEqual(["aster.example"]);
  });

  it("takes a new one for another that is here", async () => {
    await give(nmap, [{ type: "host", value: "Portal-01", observedAt: at(2) }]);
    await give(agent, [{ type: "host", value: "portal-one", os: "Debian 13", observedAt: at(3) }]);
    const portal = await asset("portal-01");
    expect(await answer("portal-one", { do: "asset", assetId: portal.id })).toMatchObject({ state: "accepted", assetId: portal.id });
    expect(await asset("portal-01")).toMatchObject({ os: "Debian 13", name: "Portal-01" });
    // It is known by that name now.
    await give(nmap, [{ type: "host", value: "portal-one", observedAt: at(6) }]);
    expect(await asset("portal-01")).toMatchObject({ name: "Portal-01", lastSeenAt: new Date(at(6)) });
    expect(await count(db.InventoryAsset.where({ mergedIntoId: null }))).toBe(1);
  });

  it("accepts ports, ways in and that something is gone", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, observedAt: at(2), services: [{ port: 443, name: "https", product: "nginx", version: "1.28" }] }]);
    await give(agent, [{ type: "ip", value: PORTAL, observedAt: at(3), services: [{ port: 443, product: "nginx", version: "1.29" }, { port: 22, name: "ssh" }], exposure: [{ level: "exposed", via: "portal.aster.example", how: "gateway" }] }]);
    expect((await open()).map((p) => [p.what, p.kind])).toEqual([["22/tcp", "service"], ["443/tcp", "service"], ["portal.aster.example", "exposure"]]);
    const later = await one("443/tcp");
    expect((await standings(db, [later])).get(later.id)?.now).toEqual({ state: "open", name: "https", product: "nginx", version: "1.28" });
    await answer("22/tcp", { do: "accept" });
    await answer("portal.aster.example", { do: "accept" });
    // Another scan saw something newer. Accepting the older word is what a person says, so it counts.
    await give(nmap, [{ type: "ip", value: PORTAL, observedAt: at(4), services: [{ port: 443, name: "https", product: "nginx", version: "1.30" }] }]);
    await answer("443/tcp", { do: "accept" });
    const a = await asset(PORTAL);
    expect(a).toMatchObject({ exposure: "exposed", exposedVia: "portal.aster.example" });
    const ports = async () => (await db.InventoryService.where({ assetId: a.id }).orderBy((s) => s.port.asc()).all()).map((s) => [s.port, s.name, s.version, s.held]);
    expect(await ports()).toEqual([[22, "ssh", "", false], [443, "https", "1.29", true]]);

    await give(agent, [{ type: "ip", value: PORTAL, observedAt: at(5), services: [{ port: 22, name: "ssh", product: "OpenSSH", version: "9.9" }], exposure: [{ level: "internal" }] }]);
    await answer("22/tcp", { do: "correct", value: { name: "sftp", product: "OpenSSH", version: "10" } });
    await answer("internal", { do: "accept" });
    expect((await ports())[0]).toEqual([22, "sftp", "10", true]);
    // Nobody knows what it is after all: a person can say that too.
    await give(agent, [{ type: "ip", value: PORTAL, observedAt: at(5), services: [{ port: 22, name: "ssh", product: "Dropbear", version: "2024.85" }] }]);
    await answer("22/tcp", { do: "correct", value: { name: "ssh", product: "", version: "" } });
    expect(await db.InventoryService.first({ assetId: a.id, port: 22 })).toMatchObject({ name: "ssh", product: "", version: "", held: true });
    expect((await asset(PORTAL)).exposure).toBe("internal");
    await give(agent, [{ type: "ip", value: PORTAL, observedAt: at(6), exposure: [{ level: "exposed", via: "shop.aster.example" }] }]);
    await answer("shop.aster.example", { do: "correct", value: { level: "restricted", via: "vpn.aster.example", how: "vpn" } });
    expect(await asset(PORTAL)).toMatchObject({ exposure: "restricted", exposedVia: "vpn.aster.example" });

    await give(agent, [{ type: "ip", value: PORTAL, retired: true, observedAt: at(7) }]);
    await answer(PORTAL, { do: "accept" });
    expect((await asset(PORTAL)).state).toBe("retired");
    // Seen again, so it is back.
    await give(nmap, [{ type: "ip", value: PORTAL, observedAt: at(8) }]);
    expect((await asset(PORTAL)).state).toBe("active");
    await give(agent, [{ type: "ip", value: PORTAL, retired: true, observedAt: at(9) }]);
    await give(nmap, [{ type: "ip", value: PORTAL, observedAt: at(10) }]);
    expect(await answer(PORTAL, { do: "accept" })).toMatchObject({ state: "outdated" });
  });

  /** An approved finding about the portal, with what it gives to the inventory waiting for an answer. */
  async function findingSays(values: Record<string, unknown>, more: { approved?: boolean } = {}) {
    await savePolicy(db, { customerId: null, set: { findings: { mode: "review", fields: ["hostname", "tags"], creates: true } } });
    const e = await db.Engagement.create({ code: "PT-1", title: "Portal", type: "web_app", customerId: aster });
    const f = await db.Finding.create({ engagementId: e.id, number: 1, title: "Old web server", severity: "high", state: "ready", releasedAt: new Date(), status: "open" });
    const a = await asset(PORTAL);
    const send = async (v = values, fresh: { type: "ip"; value: string }[] = []) => giveFrom(db, { from: "finding", giving: await givingOf(db, "finding", e), engagement: e, finding: f, byId: by.byId, ...more }, [{ assetId: a.id, values: v }], fresh);
    await send();
    return { e, f, a, send };
  }

  it("puts away what a finding or an engagement suggested and doesn't stand behind any more", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01" }]);
    const { e, f, send } = await findingSays({ hostname: "web-01", tags: ["Legacy"] });
    await send({ hostname: "web-01" }, [{ type: "ip", value: "10.42.16.77" }]);
    const all = await open();
    expect(all.map((p) => [p.what, p.findingId, p.reason])).toEqual([["10.42.16.77", f.id, "not_trusted"], ["hostname", f.id, "not_trusted"], ["tags", f.id, "not_trusted"]]);
    const over = async () => [...(await standings(db, await open())).entries()].flatMap(([id, s]) => (s.over ? [all.find((p) => p.id === id)!.what] : [])).sort();
    expect(await over()).toEqual([]);
    // The settings leave out one of them.
    await savePolicy(db, { customerId: null, set: { findings: { mode: "review", fields: ["hostname"], creates: false } } });
    expect(await over()).toEqual(["10.42.16.77", "tags"]);
    // Somebody answers from a page that is still open.
    expect(await answer("tags", { do: "accept" })).toMatchObject({ state: "outdated" });
    expect((await asset(PORTAL)).tags).toEqual([]);
    await db.Finding.where({ id: f.id }).updateFirst({ status: "false_positive" });
    expect(await over()).toEqual(["10.42.16.77", "hostname"]);
    await db.Finding.where({ id: f.id }).updateFirst({ status: "open" });
    expect(await over()).toEqual(["10.42.16.77"]);
    await db.Engagement.where({ id: e.id }).updateFirst({ lock: "locked" });
    // One answer for each, in the order they were asked.
    const left = await open();
    expect(left).toHaveLength(2);
    expect(await decideAll(db, left.map((p) => ({ id: p.id })), { do: "accept" }, by)).toEqual(left.map((p) => expect.objectContaining({ id: p.id, state: "outdated" })));
    expect(await open()).toEqual([]);
    expect((await asset(PORTAL)).hostname).toBe("portal-01");
    expect(await count(db.InventoryAsset)).toBe(1);
  });

  it("takes away what only a finding said that doesn't apply any more, or keeps it", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01" }]);
    const { f, a } = await findingSays({ hostname: "web-01", tags: ["Legacy"] }, { approved: true });
    expect(await asset(PORTAL)).toMatchObject({ hostname: "web-01", tags: ["Legacy"] });
    const asked = async () => {
      await doubtGiven(db, f.id);
      const is = await standings(db, await open());
      return (await open()).filter((p) => !is.get(p.id)!.over).map((p) => p.what);
    };
    expect(await asked()).toEqual(["hostname", "tags"]);
    const p = await one("hostname");
    expect([p.reason, p.findingId, answersTo(p)]).toEqual(["unsupported", null, ["accept", "keep", "correct"]]);
    expect((await standings(db, [p])).get(p.id)).toMatchObject({ now: "web-01", would: "portal-01", over: false });
    await expect(decide(db, p, { do: "dismiss" }, by)).rejects.toMatchObject({ code: "notThis" });
    // Another scan has a newer name by now. That is what is left without it.
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-02", observedAt: at(3) }]);
    expect((await standings(db, [p])).get(p.id)).toMatchObject({ would: "portal-02" });
    expect(await answer("hostname", { do: "accept" })).toMatchObject({ state: "accepted", assetId: a.id });
    expect((await asset(PORTAL)).hostname).toBe("portal-02");
    // Nor is it found under that name any more.
    expect((await asset(PORTAL)).names.split(" ")).toEqual([PORTAL, "portal-02", "portal-01"]);
    expect(await db.InventoryChange.where({ assetId: a.id, what: "hostname" }).orderBy((c) => c.at.desc()).first()).toMatchObject({ before: "web-01", after: "portal-02", byId: by.byId });

    await answer("tags", { do: "keep" });
    expect((await asset(PORTAL)).tags).toEqual(["Legacy"]);
    // Nobody is asked twice about what they kept.
    expect(await asked()).toEqual([]);
  });

  it("asks no more about a doubtful value that somebody else says too, or that isn't there, and takes another one", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL }]);
    const { f, a } = await findingSays({ hostname: "web-01" }, { approved: true });
    await doubtGiven(db, f.id);
    const p = await one("hostname");
    expect((await standings(db, [p])).get(p.id)).toMatchObject({ now: "web-01", would: null, over: false });
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(2) }]);
    expect(await answer("hostname", { do: "accept" })).toMatchObject({ state: "outdated" });
    expect((await asset(PORTAL)).hostname).toBe("web-01");

    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01", observedAt: at(3) }]);
    await doubtGiven(db, f.id);
    await answer("hostname", { do: "correct", value: "portal-primary" });
    expect((await asset(PORTAL)).hostname).toBe("portal-primary");
    // Without the word of the finding: once nobody holds the name, the scan's counts.
    expect((await db.InventoryFact.where({ assetId: a.id, field: "hostname" }).all()).map((x) => x.value).sort()).toEqual(["portal-01", "portal-primary"]);
  });

  it("merges two that a source takes for one, or keeps them apart", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL }, { type: "ip", value: "10.42.16.25" }, { type: "ip", value: "10.42.16.26" }]);
    const [a, b, c] = [await asset(PORTAL), await asset("10.42.16.25"), await asset("10.42.16.26")];
    const suggest = (other: typeof b) => db.InventoryProposal.create({ sourceId: agent.id, customerId: aster, assetId: a.id, kind: "merge", what: other.key, suggested: json({ id: other.id, name: other.key }), reason: "not_trusted", key: `merge ${other.id}`, observedAt: new Date(at(3)) });
    const [first, second] = [await suggest(b), await suggest(c)];
    expect(await decide(db, first, { do: "keep" }, by)).toMatchObject({ state: "kept", assetId: a.id });
    await decide(db, second, { do: "accept" }, by);
    expect((await db.InventoryAsset.where((x) => x.mergedIntoId.isNotNull()).all()).map((x) => [x.key, x.mergedIntoId])).toEqual([["10.42.16.26", a.id]]);
  });

  it("answers many at once, and one that can't be answered doesn't stop the rest", async () => {
    const many: AssetReport[] = Array.from({ length: 300 }, (_, i) => ({ type: "ip", value: `10.42.${20 + Math.floor(i / 200)}.${1 + (i % 200)}`, hostname: `pc-${i}`, observedAt: at(2) }));
    await give(agent, many);
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01", observedAt: at(1) }]);
    await give(agent, [{ type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(3) }]);
    const all = await open();
    expect(all).toHaveLength(301);
    await db.InventoryProposal.where({ what: "10.42.20.7" }).updateAndCount({ state: "dismissed" });
    await db.InventoryProposal.where({ what: "10.42.20.8" }).updateAndCount({ suggested: json({ type: "ip", value: "not an address" }) });
    const is = await standings(db, all);
    const out = await decideAll(db, [...all.map((p) => ({ id: p.id, ...(p.what !== "10.42.20.8" && { mark: is.get(p.id)!.mark }) })), { id: "nothing" }], { do: "accept" }, by);
    expect(out).toHaveLength(302);
    const wrong = out.flatMap((o) => ("error" in o ? [[all.find((p) => p.id === o.id)?.what, o.error]] : []));
    expect(wrong).toEqual([["10.42.20.7", "decided"], ["10.42.20.8", "failed"], [undefined, "gone"]]);
    expect(await count(db.InventoryAsset)).toBe(299);
    expect((await asset(PORTAL)).hostname).toBe("web-01");
    expect((await open()).map((p) => p.what)).toEqual(["10.42.20.8"]);
  });

  it("says no to many at once, and why it can't to some", async () => {
    await give(nmap, [{ type: "ip", value: PORTAL, hostname: "portal-01", observedAt: at(1) }]);
    await give(agent, [...Array.from({ length: 40 }, (_, i): AssetReport => ({ type: "ip", value: `10.42.20.${1 + i}`, observedAt: at(2) })), { type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(3) }]);
    const all = await open();
    const named = (what: string) => there(all.find((p) => p.what === what));
    const is = await standings(db, all);
    // One that somebody else answered, one that changed, one that is there by now, and a name that nobody disputes any more.
    await decide(db, named("10.42.20.1"), { do: "dismiss" }, by);
    await give(nmap, [{ type: "ip", value: "10.42.20.3", observedAt: at(2) }, { type: "ip", value: PORTAL, hostname: "web-01", observedAt: at(4) }]);
    const out = await decideAll(db, [...all.map((p) => ({ id: p.id, mark: p.what === "10.42.20.2" ? "another" : is.get(p.id)!.mark })), { id: "nothing" }], { do: "dismiss" }, by);
    const said = (what: string) => out.find((o) => o.id === named(what).id);
    expect(out).toHaveLength(all.length + 1);
    expect(said("10.42.20.1")).toMatchObject({ error: "decided" });
    expect(said("10.42.20.2")).toMatchObject({ error: "changed" });
    expect(said("10.42.20.3")).toMatchObject({ error: "changed" });
    expect(said("hostname")).toMatchObject({ state: "outdated", assetId: (await asset(PORTAL)).id });
    expect(out.at(-1)).toMatchObject({ error: "gone" });
    expect(out.filter((o) => "state" in o && o.state === "dismissed")).toHaveLength(37);
    expect(await count(db.InventoryAsset)).toBe(2);
    expect((await open()).map((p) => p.what).sort()).toEqual(["10.42.20.2", "10.42.20.3"]);
    // The same again isn't asked again.
    await give(agent, [{ type: "ip", value: "10.42.20.9", observedAt: at(4) }]);
    expect((await open()).map((p) => p.what).sort()).toEqual(["10.42.20.2", "10.42.20.3"]);
  });
});
