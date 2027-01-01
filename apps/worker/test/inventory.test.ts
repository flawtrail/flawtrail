import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, byHand, decide, leading, savePolicy, setState, settle, sourceFor, takeIn, tidyInventory, type Delivery, type Source } from "@flawtrail/db/inventory";
import type { AssetReport, SourceKind, SourceRules } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// How reports from everywhere come together in the asset inventory, against a real PostgreSQL in a database of its own.

await testDatabase("_inv_intake_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const trusted: Partial<SourceRules> = { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" };
const at = (n: number) => `2026-06-${String(n).padStart(2, "0")}T10:00:00Z`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("the inventory's intake", () => {
  let aster: string;
  let orbit: string;
  const source = (key: string, kind: SourceKind, rules: Partial<SourceRules> = trusted) => sourceFor(db, kind, key, key, rules);
  const give = (s: Source, assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: s, customerId: aster, assets, observedAt: new Date(at(1)), ...more });
  const asset = async (key: string, customerId = aster) => there(await db.InventoryAsset.where({ customerId, key }).first());
  const open = () => db.InventoryProposal.where({ state: "open" }).orderBy((p) => p.createdAt.asc()).all();

  beforeAll(async () => {
    process.env.SECRETS_KEY = "a-key-for-tests-only-of-more-than-32-characters";
  });
  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
  });

  it("makes an asset with what was said about it, and does nothing the second time", async () => {
    const nmap = await source("import:nmap", "import");
    const report: AssetReport[] = [
      { type: "ip", value: "10.42.16.24", observedAt: at(2), hostname: "portal-01", names: ["portal-01.aster.internal"], environment: "production", tags: ["Production"], services: [{ port: 22, name: "ssh", product: "OpenSSH", version: "9.9" }, { port: 443, name: "https" }, { port: 443, transport: "udp", name: "h3" }] },
      { type: "network", value: "10.42.16.7/24", name: "Application servers", tags: ["DMZ"] },
      { type: "ip", value: "10.42.16.300" },
    ];
    const first = await give(nmap, report);
    expect(first.counts).toEqual({ created: 2, enriched: 0, unchanged: 0, review: 0, rejected: 1 });
    expect(first.results[2]).toMatchObject({ what: "10.42.16.300", why: ["10.42.16.300 isn't an IP address"] });

    const a = await asset("10.42.16.24");
    expect(a).toMatchObject({ hostname: "portal-01", environment: "Production", tags: ["Production"], inheritedTags: ["DMZ"], ipKey: "40a2a1018", exposure: "unknown", customerId: aster });
    expect(a.names).toContain("portal-01.aster.internal");
    expect((await asset("10.42.16.0/24")).prefix).toBe(24);
    expect(await db.InventoryService.where({ assetId: a.id }).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).select("port", "transport", "product").all()).toEqual([
      { port: 22, transport: "tcp", product: "OpenSSH" },
      { port: 443, transport: "tcp", product: "" },
      { port: 443, transport: "udp", product: "" },
    ]);

    // All of it was found together, so that is one line for each.
    const made = await db.InventoryChange.where({ assetId: a.id }).all();
    expect(made.map((c) => [c.kind, c.after])).toEqual([["created", expect.objectContaining({ name: "10.42.16.24", ports: ["22/tcp", "443/tcp", "443/udp"], more: 0 })]]);
    expect(await count(db.InventoryChange)).toBe(2);
    await give(nmap, [{ type: "ip", value: "10.42.16.25", observedAt: at(2), services: Array.from({ length: 14 }, (_, i) => ({ port: 8000 + i })) }]);
    expect((await db.InventoryChange.where({ assetId: (await asset("10.42.16.25")).id }).all()).map((c) => c.after)).toEqual([expect.objectContaining({ ports: Array.from({ length: 10 }, (_, i) => `${8000 + i}/tcp`), more: 4 })]);

    const before = [await count(db.InventoryChange), await count(db.InventoryObservation), await count(db.InventoryFact)];
    const second = await give(nmap, report);
    expect(second.counts).toEqual({ created: 0, enriched: 0, unchanged: 2, review: 0, rejected: 1 });
    expect([await count(db.InventoryChange), await count(db.InventoryObservation), await count(db.InventoryFact)]).toEqual(before);
    expect((await asset("10.42.16.24")).revision).toBe(a.revision);
  });

  it("calls an address or a domain what it is called now", async () => {
    const cmdb = await source("plugin:cmdb", "plugin", trusted);
    const both = (name: string, n: number): AssetReport[] => [{ type: "ip", value: "10.42.16.24", name: `${name} address`, observedAt: at(n) }, { type: "domain", value: "portal.aster.example", name, observedAt: at(n) }];
    await give(cmdb, both("Portal", 2));
    await give(cmdb, both("Customer portal", 3));
    expect([(await asset("10.42.16.24")).name, (await asset("portal.aster.example")).name]).toEqual(["Customer portal address", "Customer portal"]);
    // Not saying a name doesn't take it away.
    await give(cmdb, [{ type: "domain", value: "portal.aster.example", observedAt: at(4) }]);
    expect((await asset("portal.aster.example")).name).toBe("Customer portal");
  });

  it("keeps the same address of two customers, and of two networks, apart", async () => {
    const scan = await source("import:nmap", "import");
    await give(scan, [{ type: "ip", value: "10.42.16.24", hostname: "portal-01" }]);
    await give(scan, [{ type: "ip", value: "10.42.16.24", hostname: "printer" }], { customerId: orbit });
    expect([(await asset("10.42.16.24")).hostname, (await asset("10.42.16.24", orbit)).hostname]).toEqual(["portal-01", "printer"]);

    await give(scan, [{ type: "ip", value: "10.42.16.24", hostname: "camera", network: "Warehouse" }]);
    expect(await count(db.InventoryAsset.where({ customerId: aster, key: "10.42.16.24" }))).toBe(2);
    // Now nobody can tell which one a source means that doesn't say.
    const unsaid = await give(scan, [{ type: "ip", value: "10.42.16.24", hostname: "door" }]);
    expect(unsaid.counts.review).toBe(1);
    expect((await open())[0]).toMatchObject({ kind: "new", reason: "ambiguous", what: "10.42.16.24" });
    // An address on the internet is one and the same, wherever it was seen from.
    await give(scan, [{ type: "ip", value: "203.0.113.9", network: "Warehouse", services: [{ port: 443 }] }, { type: "ip", value: "203.0.113.9" }]);
    expect(await asset("203.0.113.9")).toMatchObject({ exposure: "exposed" });
  });

  it("lets a late report add to what is known without undoing what is newer", async () => {
    const scan = await source("import:nmap", "import");
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(10), hostname: "new-name", services: [{ port: 80, product: "nginx", version: "1.28" }] }]);
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(3), hostname: "old-name", services: [{ port: 80, product: "nginx", version: "1.20" }, { port: 21, name: "ftp" }] }]);
    const a = await asset("10.0.0.5");
    expect(a).toMatchObject({ hostname: "new-name", firstSeenAt: new Date(at(3)), lastSeenAt: new Date(at(10)) });
    expect((await db.InventoryService.first({ assetId: a.id, port: 80 }))?.version).toBe("1.28");
    expect(await count(db.InventoryService.where({ assetId: a.id }))).toBe(2);
    expect(await count(db.InventoryObservation.where({ assetId: a.id }))).toBe(3);
  });

  it("takes a port for gone only when a scan looked at it", async () => {
    const scan = await source("import:nmap", "import");
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(1), services: [{ port: 80 }, { port: 8443 }] }]);
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(2), services: [{ port: 80 }] }]);
    const a = await asset("10.0.0.5");
    const state = async () => (await db.InventoryService.first({ assetId: a.id, port: 8443 }))?.state;
    expect(await state()).toBe("open");
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(3), services: [{ port: 80 }], scanned: { tcp: "1-1024" } }]);
    expect(await state()).toBe("open");
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(4), services: [{ port: 80 }], scanned: { tcp: "1-65535" } }]);
    expect(await state()).toBe("missing");
    await give(scan, [{ type: "ip", value: "10.0.0.5", observedAt: at(5), services: [{ port: 8443, state: "closed" }] }]);
    expect(await state()).toBe("closed");
  });

  describe("doesn't bring back what was over, when an old report comes in late or again", () => {
    const ended = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

    it("a port", async () => {
      const [nmap, masscan] = [await source("import:nmap", "import"), await source("import:masscan", "import")];
      const all = { tcp: "1-65535" };
      await give(nmap, [{ type: "ip", value: "203.0.113.9", observedAt: at(7), services: [{ port: 443 }, { port: 8443 }], scanned: all }]);
      await give(nmap, [{ type: "ip", value: "203.0.113.9", observedAt: at(9), services: [{ port: 443 }], scanned: all }]);
      const port = async () => there(await db.InventoryService.where({ port: 8443 }).first());
      expect(await port()).toMatchObject({ state: "missing", goneAt: new Date(at(9)) });
      await give(masscan, [{ type: "ip", value: "203.0.113.9", observedAt: at(8), services: [{ port: 8443 }] }]);
      expect(await port()).toMatchObject({ state: "missing", lastSeenAt: new Date(at(8)) });
      await give(masscan, [{ type: "ip", value: "203.0.113.9", observedAt: at(10), services: [{ port: 8443 }] }]);
      expect(await port()).toMatchObject({ state: "open", goneAt: null });
    });

    it("a name, and what it led to", async () => {
      const dns = await source("plugin:dns", "plugin");
      const monday: AssetReport = { type: "domain", value: "portal.aster.example", observedAt: at(7), dns: [{ type: "A", value: "203.0.113.1" }] };
      await give(dns, [{ type: "ip", value: "203.0.113.1", observedAt: at(7) }, { type: "ip", value: "203.0.113.2", observedAt: at(7) }, monday]);
      await give(dns, [{ ...monday, observedAt: at(9), dns: [{ type: "A", value: "203.0.113.2" }] }]);
      const records = async () => (await db.InventoryDns.orderBy((r) => r.value.asc()).all()).map((r) => [r.value, ended(r.firstSeenAt), ended(r.endedAt)]);
      const leads = async () => (await db.InventoryRelation.include("to", (a) => a.select("key")).all()).map((r) => [r.to?.key, ended(r.endedAt)]).sort();
      const now = [["203.0.113.1", "2026-06-07", "2026-06-09"], ["203.0.113.2", "2026-06-09", null]];
      const led = [["203.0.113.1", "2026-06-09"], ["203.0.113.2", null]];
      expect([await records(), await leads()]).toEqual([now, led]);
      const changes = await count(db.InventoryChange);
      await give(dns, [monday]);
      await give(dns, [{ ...monday, observedAt: at(8) }]);
      expect([await records(), await leads(), await count(db.InventoryChange)]).toEqual([now, led, changes]);
      // It really moved back.
      await give(dns, [{ ...monday, observedAt: at(11) }]);
      expect(await records()).toEqual([["203.0.113.1", "2026-06-07", null], ["203.0.113.2", "2026-06-09", "2026-06-11"]]);
      expect(await leads()).toEqual([["203.0.113.1", null], ["203.0.113.2", "2026-06-11"]]);
    });

    it("a certificate", async () => {
      const httpx = await source("import:httpx", "import");
      const saw = (n: string, d: number): AssetReport[] => [{ type: "ip", value: "203.0.113.9", observedAt: at(d), services: [{ port: 443, tls: true, certificate: { sha256: n.repeat(64), subject: "CN=portal" } }] }];
      await give(httpx, saw("a", 7));
      await give(httpx, saw("b", 9));
      const uses = async () => (await db.InventoryCertificateUse.orderBy((u) => u.key.asc()).all()).map((u) => [u.key[0], ended(u.firstSeenAt), ended(u.lastSeenAt), ended(u.endedAt)]);
      const now = [["a", "2026-06-07", "2026-06-07", "2026-06-09"], ["b", "2026-06-09", "2026-06-09", null]];
      expect(await uses()).toEqual(now);
      const changes = await count(db.InventoryChange);
      await give(httpx, saw("a", 8));
      // One that nobody told about while it was there.
      await give(httpx, saw("c", 8));
      expect(await uses()).toEqual([["a", "2026-06-07", "2026-06-08", "2026-06-09"], now[1], ["c", "2026-06-08", "2026-06-08", "2026-06-09"]]);
      expect(await count(db.InventoryChange)).toBe(changes);
    });

    it("an asset that a register retired", async () => {
      const [cmdb, lookup, nmap] = [await source("plugin:cmdb", "plugin"), await source("plugin:lookup", "plugin"), await source("import:nmap", "import")];
      const state = async () => (await asset("203.0.113.9")).state;
      const said = (d: number, more: Partial<AssetReport> = {}): AssetReport[] => [{ type: "ip", value: "203.0.113.9", observedAt: at(d), ...more }];
      await give(nmap, said(1, { services: [{ port: 443 }] }));
      await give(cmdb, said(10, { seen: false, retired: true }));
      expect(await asset("203.0.113.9")).toMatchObject({ state: "retired", lastSeenAt: new Date(at(1)) });
      await give(lookup, said(11, { seen: false, hosting: { provider: "Harbour" } }));
      await give(nmap, said(5));
      expect(await state()).toBe("retired");
      await give(nmap, said(12));
      expect(await state()).toBe("active");
      // The register isn't kept up. That it says the same thing every day doesn't put it away every day.
      expect((await give(cmdb, said(13, { seen: false, retired: true }))).results[0]).toMatchObject({ result: "unchanged", why: [expect.stringContaining("was seen after")] });
      expect(await state()).toBe("active");
      // There again, says the register, and then gone: that is news.
      await give(cmdb, said(14, { seen: false }));
      await give(cmdb, said(15, { seen: false, retired: true }));
      expect(await state()).toBe("retired");
      await give(cmdb, said(16, { seen: false }));
      expect(await state()).toBe("active");
    });

    it("an asset in the archive", async () => {
      const [cmdb, nmap] = [await source("plugin:cmdb", "plugin"), await source("import:nmap", "import")];
      await give(nmap, [{ type: "ip", value: "10.0.0.5", observedAt: at(1) }]);
      await savePolicy(db, { customerId: null, set: { "types.ip": { archiveDays: 10 } } });
      await tidyInventory(db, {}, new Date(at(15)));
      expect((await asset("10.0.0.5")).state).toBe("archived");
      await give(cmdb, [{ type: "ip", value: "10.0.0.5", observedAt: at(16), seen: false, owner: "Kari" }]);
      expect((await asset("10.0.0.5")).state).toBe("archived");
      await give(nmap, [{ type: "ip", value: "10.0.0.5", observedAt: at(17) }]);
      expect((await asset("10.0.0.5")).state).toBe("active");
      // What a person put away stays there.
      await setState(db, [await asset("10.0.0.5")], "archived", { byId: null, sourceId: (await byHand(db)).id });
      await give(nmap, [{ type: "ip", value: "10.0.0.5", observedAt: at(18) }]);
      expect((await asset("10.0.0.5")).state).toBe("archived");
    });
  });

  it("knows that something is still so when a source that waits for approval says it again", async () => {
    const [agent, nmap] = [await source("agent:scout", "agent", { ...trusted, sees: "review", exposure: "review" }), await source("import:nmap", "import")];
    const day = (n: number) => new Date(Date.UTC(2026, 5, n, 10));
    const said = (n: number): AssetReport[] => [{ type: "ip", value: "10.0.0.5", observedAt: day(n).toISOString(), services: [{ port: 443 }], exposure: [{ level: "exposed", how: "gateway", via: "portal.aster.example" }] }];
    await give(nmap, [{ type: "ip", value: "10.0.0.5", observedAt: at(1), services: [{ port: 443 }] }]);
    await give(agent, said(2));
    const [question, ...more] = await open();
    expect([question?.kind, more]).toEqual(["exposure", []]);
    await decide(db, question!, { do: "accept" }, { byId: null });
    for (let n = 30; n <= 100; n += 35) await give(agent, said(n));
    await tidyInventory(db, {}, day(120));
    expect(await asset("10.0.0.5")).toMatchObject({ exposure: "exposed", exposedVia: "portal.aster.example" });
    expect(await open()).toEqual([]);
    // The scan is older than the last time that somebody saw the port.
    await give(nmap, [{ type: "ip", value: "10.0.0.5", observedAt: day(90).toISOString(), services: [], scanned: { tcp: "443" } }]);
    expect(there(await db.InventoryService.first({ port: 443 }))).toMatchObject({ state: "open", lastSeenAt: day(100) });
  });

  it("asks before a source that isn't trusted yet adds anything, and only once", async () => {
    const agent = await source("agent:a", "agent", { customers: [aster] });
    const report: AssetReport[] = [{ type: "ip", value: "10.42.16.24", hostname: "portal-01" }];
    expect((await give(agent, report)).counts.review).toBe(1);
    expect((await give(agent, report)).counts.review).toBe(1);
    expect(await count(db.InventoryProposal)).toBe(1);
    expect(await count(db.InventoryAsset)).toBe(0);
    await db.InventoryProposal.where({ kind: "new" }).updateAll({ state: "dismissed" });
    expect((await give(agent, report)).counts).toMatchObject({ review: 0, unchanged: 1 });
    expect((await open()).length).toBe(0);
    await expect(give(agent, report, { customerId: orbit })).rejects.toThrow("isn't allowed");
  });

  it("follows the source a field belongs to, and never what a person holds", async () => {
    const [platform, experience] = await Promise.all(["Platform", "Customer experience"].map((name) => db.Group.create({ name })));
    const scan = await source("import:nmap", "import");
    const cmdb = await source("plugin:cmdb", "plugin", { ...trusted, leads: ["support_team"] });
    await give(cmdb, [{ type: "ip", value: "10.42.16.24", team: "platform", observedAt: at(1) }]);
    const a = await asset("10.42.16.24");
    const team = async () => (await db.InventoryContact.where({ assetId: a.id, field: "support_team" }).all()).map((c) => c.groupId ?? c.name);
    expect(await team()).toEqual([platform!.id]);
    // Newer, and still not the one whose field it is.
    await give(scan, [{ type: "ip", value: "10.42.16.24", team: "Customer experience", observedAt: at(5) }]);
    expect(await team()).toEqual([platform!.id]);
    await give(cmdb, [{ type: "ip", value: "10.42.16.24", team: "Customer experience", observedAt: at(6) }]);
    expect(await team()).toEqual([experience!.id]);

    const hand = await sourceFor(db, "manual", "manual", "Entered by hand");
    await give(hand, [{ type: "ip", value: "10.42.16.24", team: { group: "Platform" } }], { held: true, observedAt: new Date() });
    expect(await team()).toEqual([platform!.id]);
    const later = await give(cmdb, [{ type: "ip", value: "10.42.16.24", team: "Nobody knows them", observedAt: at(8) }]);
    expect(later.counts.review).toBe(1);
    expect(await team()).toEqual([platform!.id]);
    expect((await open())[0]).toMatchObject({ kind: "value", what: "support_team", reason: "person_unknown", suggested: [{ name: "Nobody knows them" }] });
  });

  it("writes a tag the way it is written already, in whatever order the sources are read", () => {
    const at = new Date();
    const facts = [["manual", ["Pci", "Office"], true], ["nmap", ["PCI"], false], ["cmdb", ["pci", "old"], false]].map(([sourceId, value, held]) => ({ sourceId, value, held, field: "tags", observedAt: at })) as Parameters<typeof settle>[1];
    const tags = (now: string[], said = facts) => settle({ key: "10.42.0.1", name: "", winners: {}, tags: now }, said, leading([]), new Map()).is.tags;
    for (const said of [facts, facts.toReversed(), [facts[1]!, facts[0]!, facts[2]!]]) {
      for (const is of ["PCI", "pci", "Pci"]) expect(tags([is], said)).toEqual(["Office", "old", is]);
      expect(tags([], said)).toEqual(["Office", "old", "PCI"]);
    }
    // Nobody writes it so any more.
    expect(tags(["pCI"])).toEqual(["Office", "old", "PCI"]);
  });

  it("ties names to addresses where the domain is known, and asks about one that isn't", async () => {
    const scan = await source("import:nmap", "import");
    await give(scan, [{ type: "domain", value: "aster.example" }]);
    await give(scan, [{ type: "ip", value: "203.0.113.9", names: ["Portal.Aster.example.", "www.orbit.example", "ec2-203-0-113-9.eu-north-1.compute.amazonaws.com"] }]);
    const portal = await asset("portal.aster.example");
    expect(portal).toMatchObject({ type: "domain", registered: "aster.example" });
    const ip = await asset("203.0.113.9");
    expect(ip).toMatchObject({ provider: "aws", region: "eu-north-1" });
    expect(await db.InventoryRelation.where({ fromId: portal.id }).select("toId", "kind").all()).toEqual([{ toId: ip.id, kind: "resolves_to" }]);
    expect((await open()).map((p) => [p.kind, p.what])).toEqual([["new", "orbit.example"]]);

    // A record that was there before the address was known.
    await give(scan, [{ type: "domain", value: "api.aster.example", dns: [{ type: "a", value: "203.0.113.10" }] }]);
    await give(scan, [{ type: "ip", value: "203.0.113.10" }]);
    expect(await count(db.InventoryRelation.where({ toId: (await asset("203.0.113.10")).id }))).toBe(1);
  });

  it("sees a name again with its address, and changes nothing about it that stayed the same", async () => {
    const scan = await source("import:nmap", "import");
    const said = (n: number): AssetReport[] => [
      { type: "ip", value: "203.0.113.9", observedAt: at(n), names: ["portal.aster.example"], services: [{ port: 443 }], exposure: [{ level: "exposed", how: "direct" }] },
      { type: "domain", value: "shop.aster.example", observedAt: at(n), dns: [{ type: "A", value: "203.0.113.9" }], services: [{ port: 443 }] },
    ];
    await give(scan, [{ type: "domain", value: "aster.example", observedAt: at(1) }, ...said(1)]);
    expect(await asset("shop.aster.example")).toMatchObject({ exposure: "exposed" });
    const changes = await count(db.InventoryChange);
    for (const n of [5, 9]) await give(scan, said(n));
    expect((await asset("portal.aster.example")).lastSeenAt).toEqual(new Date(at(9)));
    expect(await asset("shop.aster.example")).toMatchObject({ exposure: "exposed", lastSeenAt: new Date(at(9)) });
    expect(await count(db.InventoryChange)).toBe(changes);
  });

  it("keeps every detail and every repeat of a record, without its secrets", async () => {
    const scan = await source("import:observations", "import");
    const http = { status_code: 200, headers: { "Set-Cookie": "sid=abc123456", Server: "Example", "X-Empty": "" }, flag: false, zero: 0, nothing: null };
    const record = { format: "example/1", data: { services: [{ scan_time: "2026-06-04T14:08:21.123456789Z", http: [http, http], software: [{ negative: false, literal_match: "x" }, { negative: false }], banner_hash_sha256: "ab".repeat(32) }] } };
    const report: AssetReport[] = [{ type: "ip", value: "192.0.2.80", observedAt: "2026-06-04T14:08:21.123456789Z", record, services: [{ port: 80, endpoints: [{ host: "archive.aster.example", path: "/", responses: [{ status: 200 }, { status: 200 }] }] }] }];
    expect((await give(scan, report)).counts.created).toBe(1);
    const history = [await count(db.InventoryAsset), await count(db.InventoryChange), await count(db.InventoryFact), await count(db.InventoryService)];
    expect((await give(scan, report)).counts).toMatchObject({ created: 0, enriched: 0, unchanged: 1 });
    expect([await count(db.InventoryAsset), await count(db.InventoryChange), await count(db.InventoryFact), await count(db.InventoryService)]).toEqual(history);
    const [kept, ...more] = await db.InventoryRecord.all();
    expect(more).toEqual([]);
    const body = JSON.parse(kept!.body);
    expect(body.services[0].banner_hash_sha256).toBe("ab".repeat(32));
    expect(body.services[0].http).toHaveLength(2);
    expect(body.services[0].http[1]).toEqual({ status_code: 200, headers: { "Set-Cookie": "[removed]", Server: "Example", "X-Empty": "" }, flag: false, zero: 0, nothing: null });
    expect(body.services[0].software).toEqual([{ negative: false, literal_match: "x" }, { negative: false }]);
    expect(kept!.body).toContain("2026-06-04T14:08:21.123456789Z");
    expect(kept!.removed).toEqual(["services[0].http[0].headers.Set-Cookie", "services[0].http[1].headers.Set-Cookie"]);
    const [seen, ...others] = await db.InventoryObservation.all();
    expect(others).toEqual([]);
    expect(seen).toMatchObject({ exactAt: "2026-06-04T14:08:21.123456789Z", times: 1, recordId: kept!.id });
    expect((seen!.data as { endpoints: { responses: unknown[] }[] }).endpoints[0]!.responses).toHaveLength(2);
    expect(await count(db.InventoryEndpoint)).toBe(1);
  });

  it("versions only changed routes and scopes a complete list to its source, port and virtual host", async () => {
    const scanner = await source("import:routes", "import");
    const other = await source("import:other", "import");
    const host = "api.aster.example";
    const value = "192.0.2.44";
    const operation = { method: "GET", path: "/v1/accounts/{id}", host, openapi: { operationId: "getAccount" } };
    const endpoints = Array.from({ length: 500 }, (_, i) => ({ ...operation, path: "/v1/accounts/" + i }));
    const deliver = (day: number, list: typeof endpoints, from = scanner, complete = false) =>
      give(from, [{ type: "ip", value, observedAt: at(day), services: [{ port: 443, endpoints: list, ...(complete && { completeRoutesFor: host }) }] }]);
    await deliver(1, endpoints);
    expect(await count(db.InventoryRouteRevision)).toBe(500);
    await deliver(2, endpoints);
    await deliver(3, [], other, true);
    await deliver(4, endpoints.slice(1));
    expect(await count(db.InventoryRouteRevision)).toBe(500);
    await deliver(5, endpoints.slice(1), scanner, true);
    await deliver(6, endpoints.slice(1), scanner, true);
    expect(await count(db.InventoryRouteRevision)).toBe(501);
    const missing = there(await db.InventoryRouteRevision.where({ state: "missing" }).first());
    expect(missing).toMatchObject({ version: 2, schemaVersion: 1, operation: null });
    await deliver(3, endpoints);
    expect(await count(db.InventoryRouteRevision)).toBe(501);
    await deliver(7, endpoints);
    expect(await db.InventoryRouteRevision.where({ endpointId: missing.endpointId, version: 3 }).first())
      .toMatchObject({ state: "observed", changes: ["restored"], schemaVersion: 1, operation: null });
  });

  it("retains a referenced schema until the last version that needs it expires", async () => {
    const scanner = await source("import:routes", "import");
    await savePolicy(db, { customerId: aster, set: { history: { keep: "changes", changes: 2, months: 12 } }, reset: [] });
    for (const n of [1, 2, 3, 4, 5]) {
      await give(scanner, [{ type: "ip", value: "192.0.2.50", observedAt: at(n), services: [{ port: 443, endpoints: [{
        method: "GET", path: "/health", responses: [{ status: 200 + n }],
        ...(n === 1 || n === 4 ? { openapi: { operationId: "status" + n } } : {}),
      }] }] }]);
      if (n === 3) expect((await db.InventoryRouteRevision.where({ version: 1 }).first())?.operation).toBeTruthy();
    }
    expect((await db.InventoryRouteRevision.orderBy(r => r.version.asc()).all()).map(r => r.version)).toEqual([4, 5]);
  });

  it("takes two at once one after the other", async () => {
    const [a, b] = await Promise.all([source("import:nmap", "import"), source("import:masscan", "import")]);
    const list = Array.from({ length: 300 }, (_, i): AssetReport => ({ type: "ip", value: `10.1.${Math.floor(i / 250)}.${(i % 250) + 1}`, services: [{ port: 22 }] }));
    const both = await Promise.all([give(a!, list), give(b!, [...list].reverse())]);
    expect(both.map((r) => r.counts.created).sort()).toEqual([0, 300]);
    expect(await count(db.InventoryAsset)).toBe(300);
    expect(await count(db.InventoryService)).toBe(300);
  });

  it("shows what would happen without doing it", async () => {
    const scan = await source("import:nmap", "import");
    const r = await give(scan, [{ type: "ip", value: "10.0.0.1" }, { type: "ip", value: "10.0.0.1", hostname: "a" }], { preview: true });
    expect(r.counts).toMatchObject({ created: 1, enriched: 1 });
    expect(await count(db.InventoryAsset)).toBe(0);
    expect(await count(db.InventorySpace)).toBe(0);
    // It says the same as the import does, also about what is in there twice.
    const twice: AssetReport[] = [{ type: "ip", value: "10.0.0.9", hostname: "a" }, { type: "ip", value: "10.0.0.9", hostname: "a" }, { type: "ip", value: "10.0.0.9", hostname: "a" }];
    const [would, did] = [await give(scan, twice, { preview: true }), await give(scan, twice)];
    expect(would.results.map((x) => x.result)).toEqual(["created", "unchanged", "unchanged"]);
    expect([would.counts, would.results.map((x) => x.what)]).toEqual([did.counts, did.results.map((x) => x.what)]);
  });

  it("keeps as much of the history as the settings say", async () => {
    await db.InventoryPolicy.where({ id: "org" }).updateAll({ data: json({ history: { keep: "changes", changes: 5 } }) });
    const scan = await source("import:nmap", "import");
    for (let i = 1; i <= 9; i++) await give(scan, [{ type: "ip", value: "10.0.0.1", hostname: `name-${i}`, observedAt: at(i) }]);
    const changes = await db.InventoryChange.orderBy((c) => c.at.asc()).all();
    expect(changes).toHaveLength(5);
    expect(changes.at(-1)).toMatchObject({ kind: "changed", what: "hostname", before: "name-8", after: "name-9" });
    expect((await asset("10.0.0.1")).firstSeenAt).toEqual(new Date(at(1)));
  });
});
