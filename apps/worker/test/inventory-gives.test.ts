import { beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, decide, doubtGiven, findingHolds, followFinding, give, giveByItself, givingOf, InventoryError, moveGiven, savePolicy, sourceFor, suggestedBy, takeIn, type Given } from "@flawtrail/db/inventory";
import type { AssetReport } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// What findings give to the inventory: nothing until somebody turns it on, never more than the settings and the engagement
// allow, and never what came out of the inventory in the first place. Against a real PostgreSQL in a database of its own.

await testDatabase("_inv_gives_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const PORTAL = "10.42.16.24";
const day = (n: number) => new Date(Date.UTC(2026, 5, n, 10));

describe.skipIf(!process.env.TEST_DATABASE_URL)("what findings give to the inventory", () => {
  let aster: string;
  let person: string;
  let engagementId: string;
  let portal: string;
  let findingId: string;

  const engagement = async () => there(await db.Engagement.first({ id: engagementId }));
  const finding = async () => there(await db.Finding.first({ id: findingId }));
  const giving = async () => givingOf(db, "finding", await engagement());
  const asset = async (key = PORTAL) => there(await db.InventoryAsset.where({ customerId: aster, key }).first());
  const open = () => db.InventoryProposal.where({ state: "open" }).orderBy([(p) => p.kind.asc(), (p) => p.what.asc()]).all();
  const allow = (findings: object, customerId: string | null = null) => savePolicy(db, { customerId, set: { findings }, reset: [] });
  const link = (assetId: string, serviceId: string | null = null, id = findingId) => db.InventoryFinding.create({ key: `${id}:${assetId}:${serviceId ?? ""}:`, findingId: id, assetId, serviceId, createdById: person });
  const suggest = async () => suggestedBy(db, await finding(), await giving(), aster);
  const send = async (given: Given[], more: { approved?: boolean } = {}) => give(db, { from: "finding", giving: await giving(), engagement: await engagement(), finding: await finding(), byId: person, ...more }, given);
  const everything = async () => [await count(db.InventoryFact), await count(db.InventoryChange), await count(db.InventoryProposal), await count(db.InventoryObservation), await count(db.InventoryAsset)];

  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    const role = await db.Role.create({ key: "tester", name: "Tester", permissions: [] });
    person = (await db.User.create({ email: "kari@flawtrail.example", name: "Kari Nes", kind: "human", roleId: role.id })).id;
    const theme = await db.Theme.create({ name: "Plain", draft: json({}) });
    engagementId = (await db.Engagement.create({ code: "FT", title: "Customer portal", type: "web", status: "active", customerId: aster, themeId: theme.id, createdById: person })).id;
    findingId = (await db.Finding.create({ engagementId, number: 142, title: "Password reset link can be used twice", severity: "high", state: "ready", createdById: person, affected: [`https://portal.aster.example:8443/reset ${PORTAL}`], tags: ["auth"] })).id;
    const nmap = await sourceFor(db, "import", "import:nmap", "Nmap", { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" });
    const seen: AssetReport[] = [{ type: "ip", value: PORTAL, services: [{ port: 443, name: "https", product: "nginx", version: "1.24" }] }];
    await takeIn(db, { source: nmap, customerId: aster, assets: seen, observedAt: day(1) });
    portal = (await asset()).id;
  });

  it("changes nothing while it is off, whatever is linked, approved or edited", async () => {
    const before = await everything();
    await link(portal);
    await followFinding(db, findingId);
    await db.Finding.where({ id: findingId }).updateFirst({ title: "Changed", releasedAt: day(4) });
    await followFinding(db, findingId);
    expect(await everything()).toEqual(before);
    expect(await giving()).toMatchObject({ mode: "off", why: "off" });
    await expect(send([{ assetId: portal, values: { hostname: "portal-01" } }])).rejects.toThrow(InventoryError);
    expect(await everything()).toEqual(before);
  });

  it("can be narrowed by a customer and by an engagement, and never widened", async () => {
    await allow({ mode: "review", fields: ["hostname", "system"], customers: ["somebody-else"] });
    expect(await giving()).toMatchObject({ mode: "off", why: "customer" });
    await allow({ mode: "review", fields: ["hostname", "system"] });
    expect(await giving()).toMatchObject({ mode: "review", why: "", fields: ["hostname", "system"] });
    await db.Engagement.where({ id: engagementId }).updateFirst({ gives: json({ findings: true, engagement: true, fields: ["hostname", "tags"] }) });
    expect((await giving()).fields).toEqual(["hostname"]);
    await db.Engagement.where({ id: engagementId }).updateFirst({ gives: json({ findings: false, engagement: true, fields: [] }) });
    expect(await giving()).toMatchObject({ mode: "off", why: "engagement" });
    // Something unreadable there gives nothing rather than everything.
    await db.Engagement.where({ id: engagementId }).updateFirst({ gives: json({ findings: "yes" }) });
    expect(await giving()).toMatchObject({ mode: "off", why: "engagement" });
  });

  it("only takes findings that somebody approved and that still hold", async () => {
    await allow({ mode: "auto", states: ["ready", "released"] });
    const g = await giving();
    const holds = (state: string, more = {}) => findingHolds({ state, status: "open", releasedAt: null, ...more }, g);
    expect(["triage", "draft", "in_review", "changes_requested", "ready", "dismissed"].filter((s) => holds(s))).toEqual(["ready"]);
    expect(holds("ready", { releasedAt: day(3) })).toBe(true);
    expect(holds("ready", { releasedAt: day(3), status: "false_positive" })).toBe(false);
    await allow({ mode: "auto", states: ["released"] });
    expect(findingHolds({ state: "ready", status: "open", releasedAt: null }, await giving())).toBe(false);
  });

  it("suggests what it says in its own fields, and nothing from its text", async () => {
    await allow({ mode: "review", fields: ["hostname", "software", "tags"], creates: true });
    await db.Finding.where({ id: findingId }).updateFirst({ plainText: "Also 10.42.16.99 and secret.aster.example", affected: [`https://portal.aster.example:8443/reset ${PORTAL}:8443`, "10.42.16.25", "login.php"] });
    const https = there(await db.InventoryService.where({ assetId: portal, port: 443 }).first());
    await link(portal, https.id);
    const s = await suggest();
    expect(s.assets).toHaveLength(1);
    expect(s.assets[0]!.values).toEqual([{ field: "hostname", value: "portal.aster.example", now: "" }, { field: "tags", value: ["auth"], now: [] }]);
    expect(s.assets[0]!.services.map((x) => x.port)).toEqual([443]);
    expect(s.assets[0]!.ports).toEqual([{ port: 8443, transport: "tcp" }]);
    expect(s.fresh.map((f) => f.value)).toEqual(["portal.aster.example", "10.42.16.25"]);
  });

  it("waits for somebody in review, and then says where it came from", async () => {
    await allow({ mode: "review" });
    await link(portal);
    await followFinding(db, findingId);
    const [p] = await open();
    expect(p).toMatchObject({ kind: "value", what: "hostname", suggested: "portal.aster.example", findingId, engagementId, reason: "not_trusted" });
    expect((await asset()).hostname).toBe("");
    // The same again asks nothing twice.
    await followFinding(db, findingId);
    expect((await open()).filter((x) => x.what === "hostname")).toHaveLength(1);
    await decide(db, p!, { do: "accept" }, { byId: person });
    expect((await asset()).hostname).toBe("portal.aster.example");
    const fact = there(await db.InventoryFact.where({ assetId: portal, field: "hostname" }).first());
    expect(fact.origin).toMatchObject({ findingId, engagementId });
    // Writing about an asset isn't seeing it.
    expect((await asset()).lastSeenAt).toEqual(day(1));
  });

  it("counts at once in automatic, except for new assets", async () => {
    await allow({ mode: "auto", creates: true });
    await db.Finding.where({ id: findingId }).updateFirst({ affected: [`https://portal.aster.example ${PORTAL}`, "10.42.16.25"] });
    await link(portal);
    await followFinding(db, findingId);
    expect((await asset()).hostname).toBe("portal.aster.example");
    // The domain above a name that is new here is a question of its own.
    expect((await open()).map((p) => [p.kind, p.what])).toEqual([["new", "10.42.16.25"], ["new", "aster.example"], ["new", "portal.aster.example"]]);
    expect(await count(db.InventoryAsset.where({ customerId: aster, key: "10.42.16.25" }))).toBe(0);
  });

  it("asks before it takes the place of something else, also in automatic", async () => {
    await allow({ mode: "auto", fields: ["hostname", "software", "tags"] });
    await link(portal);
    await takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap"), customerId: aster, assets: [{ type: "ip", value: PORTAL, hostname: "portal-01.aster.internal" }], observedAt: day(2) });
    const sent = await send([{ assetId: portal, values: { hostname: "portal.aster.example", tags: ["auth"] }, service: { port: 443, transport: "tcp", version: "1.25" } }, { assetId: portal, values: {}, service: { port: 8443, transport: "tcp", product: "Tomcat" } }]);
    expect(sent.counts).toMatchObject({ enriched: 2, review: 1 });
    expect(await asset()).toMatchObject({ hostname: "portal-01.aster.internal", tags: ["auth"] });
    expect(await db.InventoryService.where({ assetId: portal }).orderBy((s) => s.port.asc()).select("port", "product", "version").all()).toEqual([{ port: 443, product: "nginx", version: "1.24" }, { port: 8443, product: "Tomcat", version: "" }]);
    expect((await open()).map((p) => [p.kind, p.what])).toEqual([["service", "443/tcp"], ["value", "hostname"]]);
  });

  it("asks before it opens a port that was found closed since, also in automatic", async () => {
    await allow({ mode: "auto", fields: ["software"] });
    await link(portal);
    await takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap"), customerId: aster, assets: [{ type: "ip", value: PORTAL, services: [], scanned: { tcp: "1-65535" } }], observedAt: day(2) });
    const sent = await send([{ assetId: portal, values: {}, service: { port: 443, transport: "tcp", product: "nginx", version: "1.24" } }]);
    expect(sent.counts).toMatchObject({ enriched: 0, review: 1 });
    expect((await db.InventoryService.first({ assetId: portal, port: 443 }))?.state).toBe("missing");
    expect((await open()).map((p) => [p.kind, p.what])).toEqual([["service", "443/tcp"]]);
  });

  it("refuses fields that aren't allowed, also from somebody who may approve", async () => {
    await allow({ mode: "review", fields: ["hostname"] });
    await link(portal);
    const before = await everything();
    await expect(send([{ assetId: portal, values: { tags: ["auth"] } }], { approved: true })).rejects.toThrow("tags may not be sent");
    await expect(send([{ assetId: portal, values: {}, service: { port: 443, transport: "tcp", version: "1.25" } }], { approved: true })).rejects.toThrow("Services");
    expect(await everything()).toEqual(before);
    const orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    await takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap"), customerId: orbit, assets: [{ type: "ip", value: PORTAL }], observedAt: day(1) });
    const theirs = there(await db.InventoryAsset.where({ customerId: orbit, key: PORTAL }).first()).id;
    await expect(send([{ assetId: theirs, values: { hostname: "x.example" } }], { approved: true })).rejects.toThrow("isn't there");
    expect((await send([{ assetId: portal, values: { hostname: "portal.aster.example" } }], { approved: true })).counts).toMatchObject({ enriched: 1, review: 0 });
  });

  it("doesn't send back what came from the inventory", async () => {
    await allow({ mode: "auto" });
    await link(portal);
    await db.InventorySnapshot.create({ engagementId, target: `ip ${PORTAL}`, assetId: portal, revision: 1, field: "hostname", value: "portal.aster.example", observedAt: day(1), approvedById: person });
    const before = await everything();
    expect((await suggest()).assets[0]!.values).toEqual([]);
    expect((await send([{ assetId: portal, values: { hostname: "portal.aster.example" } }])).copied).toEqual([{ assetId: portal, field: "hostname" }]);
    await giveByItself(db, findingId);
    const after = await everything();
    // The port that it names isn't a copy of anything.
    expect([after[0], after[2], after[4]]).toEqual([before[0], before[2], before[4]]);
    expect((await asset()).hostname).toBe("");
  });

  it("puts a suggestion away when the settings changed or the finding fell before somebody answered", async () => {
    await allow({ mode: "review" });
    await link(portal);
    await followFinding(db, findingId);
    const p = (await open()).find((x) => x.what === "hostname")!;
    await allow({ mode: "off" });
    expect((await decide(db, p, { do: "accept" }, { byId: person })).state).toBe("outdated");
    expect((await asset()).hostname).toBe("");

    await allow({ mode: "review" });
    await followFinding(db, findingId);
    const q = (await open()).find((x) => x.what === "hostname")!;
    await db.Finding.where({ id: findingId }).updateFirst({ state: "dismissed" });
    expect((await decide(db, q, { do: "accept" }, { byId: person })).state).toBe("outdated");
    expect((await asset()).hostname).toBe("");
  });

  it("asks about what a withdrawn finding said, and keeps what others say too", async () => {
    await allow({ mode: "auto", fields: ["hostname", "tags"] });
    await link(portal);
    await followFinding(db, findingId);
    expect((await asset()).hostname).toBe("portal.aster.example");
    await db.Finding.where({ id: findingId }).updateFirst({ status: "false_positive", releasedAt: day(3) });
    await followFinding(db, findingId);
    const [q] = await open();
    expect(q).toMatchObject({ reason: "unsupported", what: "hostname", current: "portal.aster.example", suggested: null, findingId: null, engagementId: null });
    // It stays until somebody has looked at it.
    expect((await asset()).hostname).toBe("portal.aster.example");
    await decide(db, q!, { do: "accept" }, { byId: person });
    expect((await asset()).hostname).toBe("");

    await db.Finding.where({ id: findingId }).updateFirst({ status: "open" });
    await followFinding(db, findingId);
    await takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap"), customerId: aster, assets: [{ type: "ip", value: PORTAL, hostname: "portal.aster.example" }], observedAt: day(5) });
    expect(await doubtGiven(db, findingId)).toBe(0);
    expect((await asset()).hostname).toBe("portal.aster.example");
  });

  it("goes along when the finding becomes part of another one", async () => {
    await allow({ mode: "auto" });
    const into = (await db.Finding.create({ engagementId, number: 143, title: "The same", severity: "high", state: "ready", createdById: person })).id;
    const https = there(await db.InventoryService.where({ assetId: portal, port: 443 }).first()).id;
    await link(portal);
    await link(portal, https);
    await link(portal, null, into);
    await followFinding(db, findingId);
    await db.transaction((tx) => moveGiven(tx, findingId, into));
    const links = await db.InventoryFinding.orderBy((l) => l.key.asc()).all();
    expect(links.map((l) => [l.findingId, l.serviceId])).toEqual([[into, null], [into, https]]);
    expect(links.every((l) => l.key.startsWith(`${into}:`))).toBe(true);
    expect(there(await db.InventoryFact.where({ assetId: portal, field: "hostname" }).first()).origin).toMatchObject({ findingId: into });
  });
});
