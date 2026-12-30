import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, sourceFor, takeIn, type Delivery, type Source } from "@flawtrail/db/inventory";
import type { AssetReport, SourceKind, SourceRules } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// How reports from everywhere come together in the asset inventory, against a real PostgreSQL in a database of its own.

await testDatabase("_inventory_test");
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

    const before = [await count(db.InventoryChange), await count(db.InventoryObservation), await count(db.InventoryFact)];
    const second = await give(nmap, report);
    expect(second.counts).toEqual({ created: 0, enriched: 0, unchanged: 2, review: 0, rejected: 1 });
    expect([await count(db.InventoryChange), await count(db.InventoryObservation), await count(db.InventoryFact)]).toEqual(before);
    expect((await asset("10.42.16.24")).revision).toBe(a.revision);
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

  it("keeps every detail and every repeat of a record, without its secrets", async () => {
    const scan = await source("import:observations", "import");
    const http = { status_code: 200, headers: { "Set-Cookie": "sid=abc123456", Server: "Example", "X-Empty": "" }, flag: false, zero: 0, nothing: null };
    const record = { format: "example/1", data: { services: [{ scan_time: "2026-06-04T14:08:21.123456789Z", http: [http, http], software: [{ negative: false, literal_match: "x" }, { negative: false }] }] } };
    const report: AssetReport[] = [{ type: "ip", value: "192.0.2.80", observedAt: "2026-06-04T14:08:21.123456789Z", record, services: [{ port: 80, endpoints: [{ host: "archive.aster.example", path: "/", responses: [{ status: 200 }, { status: 200 }] }] }] }];
    await give(scan, report);
    await give(scan, report);
    const [kept, ...more] = await db.InventoryRecord.all();
    expect(more).toEqual([]);
    const body = JSON.parse(kept!.body);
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
