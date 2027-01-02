import { beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, byHand, deleteAssets, keptOf, mergeAssets, separate, sourceFor, takeIn, tryOut, undoMerge, type By, type Delivery, type Source } from "@flawtrail/db/inventory";
import type { AssetReport, SourceRules } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// Two assets that become one, and one that becomes two again, against a real PostgreSQL in a database of its own.

await testDatabase("_inv_merge_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const trusted: Partial<SourceRules> = { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" };
/** The n-th of the last forty days. From where something can be reached is forgotten after a while. */
const at = (n: number) => `${new Date(Date.now() - (40 - n) * 86_400_000).toISOString().slice(0, 10)}T10:00:00Z`;
const CERT = { sha256: "3f".repeat(32), subject: "CN=portal.aster.example", names: ["portal.aster.example"], notAfter: "2027-01-01" };

/** Everything that hangs on an asset. History and counters go on, whatever happens. */
const TABLES = ["InventoryFact", "InventoryContact", "InventoryService", "InventoryEndpoint", "InventoryObservation", "InventoryRecord", "InventoryRelation", "InventoryDns", "InventoryCertificateUse", "InventoryExposure", "InventoryImage", "InventoryNote", "InventoryFinding", "InventoryExternal", "InventorySnapshot", "InventoryProposal"];

describe.skipIf(!process.env.TEST_DATABASE_URL)("merging and separating assets", () => {
  let aster: string;
  let orbit: string;
  let me: string;
  let by: By;
  let nmap: Source;
  let cmdb: Source;
  const give = (s: Source, assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: s, customerId: aster, assets, observedAt: new Date(at(1)), ...more });
  const asset = async (key: string, more: Record<string, unknown> = {}) => there(await db.InventoryAsset.where({ customerId: aster, key, ...more }).first());
  const names = (a: { names: string }) => a.names.split(" ").sort();
  /** All of it, in the same order each time. */
  const everything = async () => {
    const rows = await Promise.all(TABLES.map(async (t) => [t, (await db.rows(sql`SELECT (to_jsonb(t) - 'id' - 'updatedAt' - 'receivedAt')::text AS r FROM ${asIs(`"${t}"`)} t ORDER BY 1`, { r: "text" })).map((x) => x.r)] as const));
    const assets = await db.rows(sql`SELECT (to_jsonb(t) - 'revision' - 'updatedAt')::text AS r FROM "InventoryAsset" t ORDER BY 1`, { r: "text" });
    return { ...Object.fromEntries(rows), assets: assets.map((x) => x.r) };
  };

  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    const tester = await db.Role.create({ key: "tester", name: "Tester", permissions: [] });
    me = (await db.User.create({ email: "kari@flawtrail.example", name: "Kari Nes", kind: "human", role: (r) => r.connect({ id: tester.id }) })).id;
    by = { byId: me, sourceId: (await byHand(db)).id };
    nmap = await sourceFor(db, "import", "import:nmap", "Nmap", trusted);
    cmdb = await sourceFor(db, "plugin", "plugin:cmdb", "CMDB", { ...trusted, leads: ["support_team"] });
  });

  /** Two addresses of one machine, each with everything that can hang on an asset. */
  async function two() {
    await db.Group.create({ name: "Platform", customerId: aster });
    await give(cmdb, [{ type: "domain", value: "aster.example" }]);
    await give(nmap, [
      {
        type: "ip", value: "10.42.16.24", hostname: "portal-01", tags: ["Production"], observedAt: at(5), externalId: "n1",
        services: [{ port: 443, name: "https", product: "nginx", version: "1.28", certificate: CERT, endpoints: [{ host: "portal.aster.example", path: "/", responses: [{ status: 200, title: "Portal" }] }] }, { port: 22, name: "ssh" }],
        record: { format: "nmap", data: { ip: "10.42.16.24" } }, exposure: [{ level: "internal" }],
      },
      {
        type: "ip", value: "10.42.16.99", hostname: "portal-01-mgmt", names: ["mgmt.aster.example"], tags: ["Management"], observedAt: at(7), externalId: "n2",
        services: [{ port: 443, name: "https", product: "nginx", version: "1.29", certificate: CERT, endpoints: [{ host: "portal.aster.example", path: "/", responses: [{ status: 200, title: "Portal, newer" }] }, { host: "mgmt.aster.example", path: "/" }] }, { port: 8443, name: "https", banner: "hello" }],
        record: { format: "nmap", data: { ip: "10.42.16.99" } }, exposure: [{ level: "exposed", how: "gateway", via: "mgmt.aster.example", port: 8443 }],
      },
    ]);
    await give(cmdb, [{ type: "ip", value: "10.42.16.99", externalId: "CI2", team: { group: "Platform" }, environment: "Production", observedAt: at(6) }]);
    await give(nmap, [{ type: "domain", value: "both.aster.example", observedAt: at(4), dns: [{ type: "A", value: "10.42.16.24" }, { type: "A", value: "10.42.16.99" }] }]);
    const [kept, gone] = [await asset("10.42.16.24"), await asset("10.42.16.99")];
    const service = async (assetId: string, port: number) => there(await db.InventoryService.first({ assetId, port }));
    await db.InventoryNote.create({ assetId: gone.id, serviceId: (await service(gone.id, 443)).id, authorId: me, text: "The way in for administrators." });
    await db.InventoryNote.create({ assetId: gone.id, authorId: me, text: "Behind the VPN." });
    return { kept, gone, service };
  }
  async function findingFor(assetId: string, service: string, second: { assetId: string; service: string }) {
    const engagement = await db.Engagement.create({ code: "A-1", title: "Portal", type: "web", customerId: aster });
    const finding = await db.Finding.create({ engagementId: engagement.id, title: "Old TLS", number: 1, severity: "low", state: "ready" });
    for (const x of [{ assetId, service }, second]) await db.InventoryFinding.create({ findingId: finding.id, assetId: x.assetId, serviceId: x.service, key: `${finding.id}:${x.assetId}:${x.service}:` });
    await db.InventorySnapshot.create({ engagementId: engagement.id, target: "ip 10.42.16.99", assetId, assetName: "10.42.16.99", revision: 1, field: "hostname", value: "portal-01-mgmt", observedAt: new Date(at(7)) });
    return finding;
  }

  it("brings together everything that was known about the two", async () => {
    const { kept, gone, service } = await two();
    const [old, other] = [await service(gone.id, 8443), await service(kept.id, 443)];
    await findingFor(gone.id, old.id, { assetId: gone.id, service: (await service(gone.id, 443)).id });
    const done = await mergeAssets(db, kept.id, gone.id, by);
    const a = await asset("10.42.16.24");

    expect(done.asset.id).toBe(kept.id);
    // The same source said what it is called: that of the one that stays counts. What only the other one had comes with it.
    expect(a).toMatchObject({ hostname: "portal-01", environment: "Production", tags: ["Management", "Production"], exposure: "exposed", exposedVia: "mgmt.aster.example", firstSeenAt: new Date(at(5)), lastSeenAt: new Date(at(7)), mergedIntoId: null });
    expect(names(a)).toEqual(["10.42.16.24", "10.42.16.99", "mgmt.aster.example", "portal-01", "portal-01-mgmt"]);
    expect((await db.InventoryContact.where({ assetId: a.id, field: "support_team" }).include("group").all()).map((c) => c.group?.name)).toEqual(["Platform"]);
    const services = await db.InventoryService.where({ assetId: a.id }).orderBy((s) => s.port.asc()).include("endpoints", (e) => e.orderBy((x) => x.host.asc())).all();
    // The same port once, as it was seen last.
    expect(services.map((s) => [s.port, s.version])).toEqual([[22, ""], [443, "1.29"], [8443, ""]]);
    expect(services[1]!.id).toBe(other.id);
    expect(services[1]!.endpoints.map((e) => [e.host, (e.data as { responses: { title?: string }[] }).responses[0]?.title])).toEqual([["mgmt.aster.example", undefined], ["portal.aster.example", "Portal, newer"]]);
    expect(services[1]).toMatchObject({ firstSeenAt: new Date(at(5)), lastSeenAt: new Date(at(7)) });
    expect(await count(db.InventoryObservation.where({ assetId: a.id }))).toBe(4);
    expect(await count(db.InventoryRecord.where({ assetId: a.id }))).toBe(2);
    expect((await db.InventoryNote.where({ assetId: a.id }).orderBy((n) => n.text.asc()).all()).map((n) => n.serviceId)).toEqual([null, other.id]);
    // One certificate on one port, and one finding at two places: each stays what it was about.
    expect(await count(db.InventoryCertificateUse.where({ assetId: a.id }))).toBe(1);
    expect((await db.InventoryFinding.where({ assetId: a.id }).all()).map((f) => f.serviceId).sort()).toEqual([old.id, other.id].sort());
    expect(await count(db.InventorySnapshot.where({ assetId: a.id }))).toBe(1);
    // A name that led to both of them leads to it once, and nothing leads to the one that is gone.
    const both = await asset("both.aster.example");
    expect((await db.InventoryRelation.where({ fromId: both.id }).all()).map((r) => r.toId)).toEqual([a.id]);
    expect(await count(db.InventoryRelation.where({ toId: gone.id }))).toBe(0);
    for (const t of ["InventoryNote", "InventoryFinding", "InventoryRecord", "InventoryCertificateUse", "InventoryExposure"] as const) expect(await count((db[t] as typeof db.InventoryNote).where({ assetId: gone.id })), t).toBe(0);

    expect((await db.InventoryAsset.first({ id: gone.id }))?.mergedIntoId).toBe(a.id);
    expect(await keptOf(db, gone.id)).toBe(a.id);
    const line = there(await db.InventoryChange.where({ assetId: a.id, kind: "merged" }).first());
    expect(line).toMatchObject({ what: "10.42.16.99", byId: me, after: { merge: done.mergeId, id: gone.id } });
    expect(await count(db.InventoryChange.where({ assetId: a.id, what: "environment", kind: "filled" }))).toBe(1);
  });

  it("moves complete API histories with a shared service and puts them back on undo", async () => {
    const { kept, gone, service } = await two();
    const a = await service(kept.id, 443), b = await service(gone.id, 443);
    const doc = await db.InventoryApi.create({ serviceId: b.id, host: "admin.aster.example" });
    const latest = () => db.InventoryApi.where({ id: doc.id }).select("serviceId").first();
    const { mergeId } = await mergeAssets(db, kept.id, gone.id, by);
    expect(await latest()).toEqual({ serviceId: a.id });
    await undoMerge(db, mergeId, by);
    expect(await latest()).toEqual({ serviceId: b.id });
  });

  it("undoes it, and both are as they were", async () => {
    const { kept, gone, service } = await two();
    await findingFor(gone.id, (await service(gone.id, 443)).id, { assetId: kept.id, service: (await service(kept.id, 443)).id });
    const before = await everything();
    const { mergeId } = await mergeAssets(db, kept.id, gone.id, by);
    expect(await count(db.InventoryFinding)).toBe(1);
    expect(await everything()).not.toEqual(before);
    expect(await undoMerge(db, mergeId, by)).toEqual({ keptId: kept.id, goneId: gone.id, stays: [], lost: {}, unlinked: [] });
    const after = await everything();
    for (const t of Object.keys(before)) expect(after[t as "assets"], t).toEqual(before[t as "assets"]);
    await expect(undoMerge(db, mergeId, by)).rejects.toThrow("undone already");
    // And once more, because nothing may be left of the first time.
    const again = await mergeAssets(db, kept.id, gone.id, by);
    await undoMerge(db, again.mergeId, by);
    expect(await everything()).toEqual(before);
  });

  it("takes what a source says about the one that is gone to the one that stayed", async () => {
    const { kept, gone } = await two();
    const report: AssetReport[] = [{ type: "ip", value: "10.42.16.99", hostname: "portal-01-mgmt", names: ["mgmt.aster.example"], tags: ["Management"], observedAt: at(7), externalId: "n2", services: [{ port: 443, name: "https", product: "nginx", version: "1.29", certificate: CERT, endpoints: [{ host: "portal.aster.example", path: "/", responses: [{ status: 200, title: "Portal, newer" }] }, { host: "mgmt.aster.example", path: "/" }] }, { port: 8443, name: "https", banner: "hello" }] }];
    await mergeAssets(db, kept.id, gone.id, by);
    const [changes, seen] = [await count(db.InventoryChange), await count(db.InventoryObservation)];
    // The same delivery again is nothing new.
    expect((await give(nmap, report)).counts).toEqual({ created: 0, enriched: 0, unchanged: 1, review: 0, rejected: 0 });
    expect([await count(db.InventoryChange), await count(db.InventoryObservation)]).toEqual([changes, seen]);

    // Both addresses go on being scanned. The name doesn't change to and fro.
    const night = (n: number): AssetReport[] => [{ ...report[0]!, observedAt: at(n), scanned: { tcp: "1-65535" } }, { type: "ip", value: "10.42.16.24", hostname: "portal-01", tags: ["Production"], observedAt: at(n), services: [{ port: 443, product: "nginx", version: "1.29" }, { port: 22 }] }];
    for (const n of [10, 11, 12]) await give(nmap, night(n));
    const a = await asset("10.42.16.24");
    expect(a).toMatchObject({ hostname: "portal-01", tags: ["Management", "Production"], lastSeenAt: new Date(at(12)) });
    expect(await count(db.InventoryChange.where({ assetId: a.id, what: "hostname" }))).toBe(0);
    expect((await db.InventoryService.first({ assetId: a.id, port: 22 }))?.state).toBe("open");
    // Only one source knew this, under the old address. It still decides about it.
    await give(cmdb, [{ type: "ip", value: "10.42.16.99", externalId: "CI2", environment: "Staging", observedAt: at(13) }]);
    expect((await asset("10.42.16.24")).environment).toBe("Staging");
    // The other address is gone, and the machine isn't.
    const retired = await give(cmdb, [{ type: "ip", value: "10.42.16.99", retired: true, observedAt: at(14) }]);
    expect(retired.results[0]!.why).toEqual(["It is part of 10.42.16.24 here, which stays"]);
    expect((await asset("10.42.16.24")).state).toBe("active");
    expect(await count(db.InventoryAsset.where({ customerId: aster, type: "ip" }))).toBe(2);
  });

  it("undoes it after more was said, and what a person changed stays where it is", async () => {
    const { kept, gone } = await two();
    const { mergeId } = await mergeAssets(db, kept.id, gone.id, by);
    // Ports that nobody saw at either of them before: one at each, and one at both.
    await give(nmap, [{ type: "ip", value: "10.42.16.99", observedAt: at(12), services: [{ port: 9090 }, { port: 9100 }] }, { type: "ip", value: "10.42.16.24", observedAt: at(12), services: [{ port: 9091 }, { port: 9100 }] }]);
    await give(cmdb, [{ type: "ip", value: "10.42.16.99", environment: "Staging", observedAt: at(13) }]);
    await give(nmap, [{ type: "ip", value: "10.42.16.99", observedAt: at(13), services: [{ port: 8443, name: "https", banner: "newer" }] }, { type: "ip", value: "10.42.16.24", observedAt: at(13), services: [{ port: 22, version: "9.9" }] }]);
    await give(await byHand(db), [{ type: "ip", value: "10.42.16.24", team: null }], { held: true, byId: me });
    const note = there(await db.InventoryNote.where({ text: "Behind the VPN." }).first());
    await db.InventoryNote.where({ id: note.id }).deleteAndCount();

    const undone = await undoMerge(db, mergeId, by);
    expect(undone).toMatchObject({ lost: { InventoryNote: 1 } });
    const [a, b] = [await asset("10.42.16.24"), await asset("10.42.16.99")];
    expect(a).toMatchObject({ environment: "", hostname: "portal-01", lastSeenAt: new Date(at(13)) });
    // What came in under its own name in the meantime was about this one.
    expect(b).toMatchObject({ environment: "Staging", hostname: "portal-01-mgmt", mergedIntoId: null });
    const on = async (id: string) => (await db.InventoryService.where({ assetId: id }).orderBy((s) => s.port.asc()).all()).map((s) => s.port);
    expect([await on(a.id), await on(b.id)]).toEqual([[22, 443, 9091, 9100], [443, 8443, 9090]]);
    expect(await count(db.InventoryService.where((s) => s.asId.isNotNull()))).toBe(0);
    const seen = await db.InventoryObservation.where({ assetId: b.id }).include("service").all();
    expect(seen.filter((o) => o.service?.port === 8443)).toHaveLength(2);
    expect(seen.every((o) => o.service?.assetId === b.id)).toBe(true);
    // The next one goes on where these ended.
    const observations = await count(db.InventoryObservation);
    await give(nmap, [{ type: "ip", value: "10.42.16.99", observedAt: at(14), services: [{ port: 8443, name: "https", banner: "newer" }] }]);
    expect(await count(db.InventoryObservation)).toBe(observations);
  });

  it("says which field stays when somebody wrote it over since", async () => {
    const { kept, gone } = await two();
    const hand = await byHand(db);
    await give(hand, [{ type: "ip", value: "10.42.16.99", os: "Debian 13" }], { held: true, byId: me });
    const { mergeId } = await mergeAssets(db, kept.id, gone.id, by);
    expect((await asset("10.42.16.24")).os).toBe("Debian 13");
    await give(hand, [{ type: "ip", value: "10.42.16.24", os: "Debian 14" }], { held: true, byId: me });
    expect((await undoMerge(db, mergeId, by)).stays).toEqual(["os"]);
    expect([(await asset("10.42.16.24")).os, (await asset("10.42.16.99")).os]).toEqual(["Debian 14", "Debian 13"]);
  });

  it("merges one that others were merged into, and undoes only from the last one back", async () => {
    await give(nmap, [1, 2, 3].map((n) => ({ type: "ip" as const, value: `10.42.16.${n}`, hostname: `web-${n}`, observedAt: at(n), services: [{ port: 80 + n }] })));
    const before = await everything();
    const [one, two_, three] = [await asset("10.42.16.1"), await asset("10.42.16.2"), await asset("10.42.16.3")];
    const first = await mergeAssets(db, two_.id, three.id, by);
    const second = await mergeAssets(db, one.id, two_.id, by);
    expect(await keptOf(db, three.id)).toBe(one.id);
    expect(names(await asset("10.42.16.1"))).toEqual(["10.42.16.1", "10.42.16.2", "10.42.16.3", "web-1", "web-2", "web-3"]);
    expect(await count(db.InventoryService.where({ assetId: one.id }))).toBe(3);
    await give(nmap, [{ type: "ip", value: "10.42.16.3", observedAt: at(9), services: [{ port: 83 }] }]);
    expect((await asset("10.42.16.1")).lastSeenAt).toEqual(new Date(at(9)));

    await expect(undoMerge(db, first.mergeId, by)).rejects.toThrow("Undo that first");
    await undoMerge(db, second.mergeId, by);
    await undoMerge(db, first.mergeId, by);
    const after = await everything();
    for (const t of TABLES.filter((x) => !["InventoryObservation", "InventoryService"].includes(x))) expect(after[t as "assets"], t).toEqual(before[t as "assets"]);
    expect((await db.InventoryService.where({ assetId: three.id }).all()).map((s) => [s.port, s.lastSeenAt])).toEqual([[83, new Date(at(9))]]);
    // Deleting it takes along what was merged into it: that would be back otherwise.
    await mergeAssets(db, one.id, two_.id, by);
    await deleteAssets(db, [one.id]);
    expect((await db.InventoryAsset.all()).map((a) => a.key)).toEqual(["10.42.16.3"]);
  });

  it("refuses what can't be one", async () => {
    await give(nmap, [{ type: "ip", value: "10.42.16.1" }, { type: "ip", value: "10.42.16.2" }, { type: "domain", value: "aster.example" }, { type: "host", value: "web-1" }]);
    await give(nmap, [{ type: "ip", value: "10.42.16.9" }], { customerId: orbit });
    const theirs = there(await db.InventoryAsset.where({ customerId: orbit }).first());
    const [a, b, d, h] = [await asset("10.42.16.1"), await asset("10.42.16.2"), await asset("aster.example"), await asset("web-1")];
    await expect(mergeAssets(db, a.id, a.id, by)).rejects.toThrow("two different");
    await expect(mergeAssets(db, a.id, theirs.id, by)).rejects.toThrow("same customer");
    await expect(mergeAssets(db, a.id, d.id, by)).rejects.toThrow("different kinds");
    await mergeAssets(db, a.id, h.id, by);
    await expect(mergeAssets(db, b.id, h.id, by)).rejects.toThrow("already");
    // The name of a machine leads to its address now.
    await give(nmap, [{ type: "host", value: "web-1", os: "Debian 13", observedAt: at(8) }]);
    expect(await asset("10.42.16.1")).toMatchObject({ os: "Debian 13", type: "ip", name: "10.42.16.1" });
  });

  it("finds the same address of two networks once they are the same machine", async () => {
    await give(nmap, [{ type: "ip", value: "10.42.16.24", network: "Oslo", services: [{ port: 22 }] }, { type: "ip", value: "10.42.16.24", network: "Bergen", services: [{ port: 22 }, { port: 80 }] }]);
    expect((await give(nmap, [{ type: "ip", value: "10.42.16.24" }])).counts.review).toBe(1);
    const [oslo, bergen] = await db.InventoryAsset.where({ key: "10.42.16.24" }).orderBy((a) => a.createdAt.asc()).include("space").all();
    const { mergeId } = await mergeAssets(db, oslo!.id, bergen!.id, by);
    const next = await give(nmap, [{ type: "ip", value: "10.42.16.24", observedAt: at(3), services: [{ port: 80 }] }]);
    expect(next.results[0]).toMatchObject({ assetId: oslo!.id, result: "unchanged" });
    await undoMerge(db, mergeId, by);
    expect(await count(db.InventoryService.where({ assetId: bergen!.id }))).toBe(2);
  });

  it("shows how it would be without doing it", async () => {
    const { kept, gone } = await two();
    const before = await everything();
    const would = await tryOut(db, (tx) => mergeAssets(tx, kept.id, gone.id, by));
    expect(would.asset).toMatchObject({ environment: "Production", tags: ["Management", "Production"] });
    expect(would.moved).toMatchObject({ InventoryService: 1, InventoryNote: 2 });
    expect(would.samePorts).toBe(1);
    expect(await everything()).toEqual(before);
    expect(await count(db.InventoryMerge)).toBe(0);
  });

  it("separates what belongs to another machine", async () => {
    const { kept, gone, service } = await two();
    await mergeAssets(db, kept.id, gone.id, by);
    const port = await service(kept.id, 8443);
    const external = there(await db.InventoryExternal.where({ externalId: "CI2" }).first());
    const { assetId, created } = await separate(db, kept.id, { services: [port.id], names: ["mgmt.aster.example"], externals: [external.id] }, { type: "ip", value: "10.42.20.7" }, by);
    expect(created).toBe(true);
    const [a, b] = [await asset("10.42.16.24"), there(await db.InventoryAsset.first({ id: assetId }))];
    expect(b).toMatchObject({ key: "10.42.20.7", customerId: aster, exposure: "exposed", firstSeenAt: new Date(at(7)), lastSeenAt: new Date(at(7)) });
    expect(names(b)).toEqual(["10.42.20.7", "mgmt.aster.example"]);
    expect(names(a)).not.toContain("mgmt.aster.example");
    expect(a.exposure).toBe("internal");
    expect((await db.InventoryObservation.where({ serviceId: port.id }).all()).map((o) => o.assetId)).toEqual([b.id]);
    expect((await db.InventoryExternal.first({ id: external.id }))?.assetId).toBe(b.id);
    for (const [id, what] of [[a.id, "10.42.20.7"], [b.id, "10.42.16.24"]] as const) expect(await db.InventoryChange.where({ assetId: id, kind: "separated" }).first()).toMatchObject({ what, after: { ports: ["8443/tcp"], names: ["mgmt.aster.example"], ids: 1 } });
    // To one that has the port already: it is one there, with what was on both.
    await give(nmap, [{ type: "ip", value: "10.42.20.8", observedAt: at(2), services: [{ port: 443, version: "1.0" }] }]);
    const there_ = await asset("10.42.20.8");
    await separate(db, kept.id, { services: [(await service(kept.id, 443)).id], names: [], externals: [] }, { assetId: there_.id }, by);
    expect(await count(db.InventoryService.where({ assetId: kept.id, port: 443 }))).toBe(0);
    expect(await service(there_.id, 443)).toMatchObject({ version: "1.29", firstSeenAt: new Date(at(2)) });
    expect(await count(db.InventoryNote.where({ assetId: there_.id }))).toBe(1);

    await expect(separate(db, kept.id, { services: [], names: ["10.42.16.99"], externals: [] }, { type: "ip", value: "10.42.20.7" }, by)).rejects.toThrow("here already");
    await expect(separate(db, kept.id, { services: [], names: [], externals: [] }, { assetId }, by)).rejects.toThrow("Choose what");
  });

  it("lets two at once merge the same pair only once", async () => {
    await give(nmap, [{ type: "ip", value: "10.42.16.1", services: [{ port: 1 }] }, { type: "ip", value: "10.42.16.2", services: [{ port: 2 }] }]);
    const [a, b] = [await asset("10.42.16.1"), await asset("10.42.16.2")];
    const both = await Promise.allSettled([mergeAssets(db, a.id, b.id, by), mergeAssets(db, b.id, a.id, by)]);
    expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await count(db.InventoryMerge)).toBe(1);
    expect(await count(db.InventoryAsset.where((x) => x.mergedIntoId.isNull()))).toBe(1);
  });

  it("knows who has spoken about an asset, also after it became one and two again", async () => {
    await give(nmap, [{ type: "ip", value: "10.42.16.24", services: [{ port: 443 }] }]);
    await give(cmdb, [{ type: "ip", value: "10.42.16.24", os: "Debian", externalId: "CI-1" } as AssetReport, { type: "ip", value: "10.42.16.99", os: "Ubuntu", externalId: "CI-2" } as AssetReport]);
    const from = async (key: string) => (await asset(key)).sources.toSorted();
    expect(await from("10.42.16.24")).toEqual([nmap.id, cmdb.id].sort());
    expect(await from("10.42.16.99")).toEqual([cmdb.id]);
    const [one, other] = [await asset("10.42.16.24"), await asset("10.42.16.99")];
    const { mergeId } = await mergeAssets(db, other.id, one.id, by);
    expect(await from("10.42.16.99")).toEqual([nmap.id, cmdb.id].sort());
    await undoMerge(db, mergeId, by);
    expect(await from("10.42.16.99")).toEqual([cmdb.id]);
    expect(await from("10.42.16.24")).toEqual([nmap.id, cmdb.id].sort());
    const port = there(await db.InventoryService.where({ assetId: one.id, port: 443 }).first());
    const { assetId } = await separate(db, one.id, { services: [port.id], names: [], externals: [] }, { type: "ip", value: "10.42.20.7" }, by);
    expect((await asset("10.42.20.7")).id).toBe(assetId);
    expect(await from("10.42.20.7")).toContain(nmap.id);
  });
});
