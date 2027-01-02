import { beforeEach, describe, expect, it, vi } from "vitest";
import { OWNER_FIELD, TEAM_FIELD, type AssetReport } from "@flawtrail/core/inventory";
import { asIs, count, db, everything, json, sql, there } from "@flawtrail/db";
import { give, addInventoryDefaults, approve, assetFields, correct, decide, decline, doubtEngagement, followEngagement, givingOf, isNews, keptIn, liveOf, matchTargets, saidInScope, savePolicy, sourceFor, takeIn, targetOf, type ScopeTarget } from "@flawtrail/db/inventory";
import { testDatabase } from "./database";

// What an engagement takes from the inventory about the targets in its scope, and what it gives back. The scope decides
// what is tested: nothing here adds to it. Against a real PostgreSQL in a database of its own.

await testDatabase("_inv_enrich_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const PORTAL = "10.42.16.24";
/** The days before today: exposure that nobody confirmed for long doesn't count. */
const START = Date.now() - 20 * 86_400_000;
const day = (n: number) => new Date(START + n * 86_400_000);
const target = (kind: string, value: string, inScope = true): ScopeTarget => ({ kind, value, inScope });
const PORTAL_TARGET = target("host", PORTAL);

describe.skipIf(!process.env.TEST_DATABASE_URL)("an engagement and the inventory", () => {
  let aster: string, orbit: string, person: string, engagementId: string;
  const systems: Record<string, string> = {};

  const source = (kind: "agent" | "import" | "plugin", name: string, more: object = {}) => sourceFor(db, kind, `${kind}:${name}`, name, { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", fields: {}, others: "auto", ...more });
  const report = async (name: string, asset: AssetReport, at: number, customerId = aster, kind: "agent" | "import" | "plugin" = "import") => takeIn(db, { source: await source(kind, name), customerId, assets: [asset], observedAt: day(at) });
  const engagement = async () => there(await db.Engagement.first({ id: engagementId }));
  const asset = async (key = PORTAL, customerId: string | null = aster) => there(await db.InventoryAsset.where({ customerId, key, mergedIntoId: null }).first());
  const scope = (items: ScopeTarget[]) => db.transaction(async (tx) => {
    // As the page saves it: every row is a new one.
    await tx.ScopeItem.where({ engagementId }).deleteAndCount();
    for (const [order, t] of items.entries()) await tx.ScopeItem.create({ engagementId, order, ...t });
  });
  const match = async (items: ScopeTarget[]) => matchTargets(db, { customerId: aster, may: everything, scope: items, targets: items });
  const says = async (key = PORTAL) => {
    const a = await asset(key);
    return (await liveOf(db, [a], new Map((await assetFields(db)).map((f) => [f.key, f])))).get(a.id)!;
  };
  const take = async (fields: string[], t = PORTAL_TARGET) => {
    const live = (await says()).filter((l) => fields.includes(l.field));
    expect(live.map((l) => l.field).sort()).toEqual([...fields].sort());
    await approve(db, { engagementId, target: targetOf(t), asset: await asset(), live, byId: person });
  };
  const kept = async (field: string, t = PORTAL_TARGET) => (await keptIn(db, engagementId)).get(targetOf(t))?.find((k) => k.field === field);
  const news = async (field: string) => { const k = await kept(field); return !!k && isNews(k, (await says()).find((l) => l.field === field)); };

  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    const role = await db.Role.create({ key: "tester", name: "Tester", permissions: [] });
    person = (await db.User.create({ email: "kari@flawtrail.example", name: "Kari Nes", kind: "human", roleId: role.id })).id;
    for (const [key, name] of [["APLAT", "Platform"], ["ACX", "Customer experience"]] as const) systems[name] = (await db.System.create({ key, name, customerId: aster })).id;
    const theme = await db.Theme.create({ name: "Plain", draft: json({}) });
    engagementId = (await db.Engagement.create({ code: "FT", title: "Customer portal", type: "web", status: "active", customerId: aster, themeId: theme.id, createdById: person })).id;
  });

  it("finds exactly the same address or name of the same customer, and leaves out what is excluded", async () => {
    await report("Nmap", { type: "ip", value: PORTAL, hostname: "portal-01", exposure: [{ level: "exposed" }] }, 1);
    for (const ip of ["10.42.16.25", "10.42.99.7"]) await report("Nmap", { type: "ip", value: ip }, 1);
    await report("Nmap", { type: "domain", value: "portal.aster.example" }, 1);
    await report("Nmap", { type: "ip", value: "10.42.50.1" }, 1, orbit);
    const items = [
      PORTAL_TARGET,
      target("url", "https://portal.aster.example:8443/reset?x=1"),
      target("host", "PORTAL-01"),
      target("domain", "*.aster.example"),
      target("ip_range", "10.42.16.0/24"),
      target("host", "10.42.99.7"),
      target("host", "10.42.50.1"),
      target("mobile_app", "Aster for iPhone"),
      target("ip_range", "10.42.99.0/24", false),
      target("url", "https://portal.aster.example/admin", false),
    ];
    const found = await match(items);
    const of = (i: number) => found.get(targetOf(items[i]!));
    expect(of(0)).toMatchObject({ is: "one", assets: [{ key: PORTAL }] });
    // One excluded page of a site doesn't take the site out.
    expect(of(1)).toMatchObject({ is: "one", assets: [{ key: "portal.aster.example" }] });
    expect(of(2)).toMatchObject({ is: "one", assets: [{ key: PORTAL }] });
    expect(of(3)).toEqual({ is: "none", why: "wildcard" });
    expect(of(4)).toMatchObject({ is: "range", assets: [], inside: { assets: 2, exposed: 1 } });
    expect(of(5)).toEqual({ is: "excluded" });
    // Orbit AS has that one, and nobody hears about it here.
    expect(of(6)).toEqual({ is: "none", why: "unknown" });
    expect(of(7)).toEqual({ is: "none", why: "other" });
    expect(found.size).toBe(8);
    expect(await count(db.ScopeItem)).toBe(0);
  });

  it("asks when an address is on two networks, and follows one that was merged", async () => {
    await report("Nmap", { type: "ip", value: PORTAL, network: "Office" }, 1);
    await report("Nmap", { type: "ip", value: PORTAL, network: "Factory" }, 1);
    const [a, b] = await db.InventoryAsset.where({ customerId: aster, key: PORTAL }).orderBy((x) => x.id.asc()).all();
    expect(await match([PORTAL_TARGET]).then((m) => m.get(targetOf(PORTAL_TARGET)))).toMatchObject({ is: "several", assets: [{ id: a!.id }, { id: b!.id }] });
    await db.InventoryAsset.where({ id: a!.id }).updateFirst({ mergedIntoId: b!.id });
    expect(await match([PORTAL_TARGET]).then((m) => m.get(targetOf(PORTAL_TARGET)))).toMatchObject({ is: "one", assets: [{ id: b!.id }] });
    await db.InventoryAsset.where({ id: b!.id }).updateFirst({ state: "archived" });
    expect((await match([PORTAL_TARGET])).get(targetOf(PORTAL_TARGET))).toEqual({ is: "none", why: "unknown" });
  });

  it("keeps what was approved until somebody accepts what the inventory says now", async () => {
    // An agent finds an address that nobody knew, a scanner a service on it, and the CMDB which system it belongs to.
    expect((await report("Agent", { type: "ip", value: PORTAL }, 1, aster, "agent")).counts.created).toBe(1);
    await report("Nmap", { type: "ip", value: PORTAL, services: [{ port: 443, name: "https", product: "nginx", version: "1.24" }] }, 2);
    await report("ServiceNow", { type: "ip", value: PORTAL, system: "Platform", tags: ["Production"] }, 3, aster, "plugin");
    // The same address at another customer is another asset.
    await report("Nmap", { type: "ip", value: PORTAL, hostname: "orbit-printer" }, 3, orbit);
    await scope([PORTAL_TARGET, target("host", "10.42.16.99")]);
    expect(await says()).toMatchObject([{ field: "system", value: systems.Platform, text: "Platform", source: "ServiceNow" }, { field: "tags", text: "Production" }, { field: "services", text: "443/tcp nginx 1.24" }]);

    await take(["system", "services"]);
    expect((await kept("system"))?.taken).toMatchObject({ text: "Platform", assetName: PORTAL, sourceName: "ServiceNow", observedAt: day(3), approvedById: person });
    expect(await news("system")).toBe(false);

    await report("ServiceNow", { type: "ip", value: PORTAL, system: "Customer experience" }, 5, aster, "plugin");
    expect((await asset()).systemId).toBe(systems["Customer experience"]);
    expect((await kept("system"))?.taken).toMatchObject({ text: "Platform" });
    expect(await news("system")).toBe(true);
    expect(await news("services")).toBe(false);
    // The scope is still what the team made it, and the other customer's is as it was.
    expect((await db.ScopeItem.where({ engagementId }).orderBy((s) => s.order.asc()).all()).map((s) => [s.value, s.systemId])).toEqual([[PORTAL, null], ["10.42.16.99", null]]);
    expect(await asset(PORTAL, orbit)).toMatchObject({ hostname: "orbit-printer", systemId: null });

    await take(["system"]);
    expect((await kept("system"))?.taken).toMatchObject({ text: "Customer experience", observedAt: day(5) });
    expect(await news("system")).toBe(false);
    // What it was before is still there to look up.
    expect((await db.InventorySnapshot.where({ engagementId, field: "system" }).orderBy((s) => s.approvedAt.asc()).all()).map((s) => [s.text, s.state])).toEqual([["Platform", "replaced"], ["Customer experience", "current"]]);
  });

  it("belongs to the target, not to its row", async () => {
    await report("ServiceNow", { type: "ip", value: PORTAL, system: "Platform" }, 1, aster, "plugin");
    await scope([PORTAL_TARGET, target("url", "https://portal.aster.example/")]);
    await take(["system"]);
    const ids = async () => (await db.ScopeItem.where({ engagementId }).all()).map((s) => s.id).sort();
    const before = await ids();
    // Saved again, in another order: other rows, the same targets.
    await scope([target("url", "https://portal.aster.example"), target("host", ` ${PORTAL} `)]);
    expect(await ids()).not.toEqual(before);
    const targets = async () => (await db.ScopeItem.where({ engagementId }).all()).map(targetOf);
    expect((await targets()).filter((t) => t === targetOf(PORTAL_TARGET))).toHaveLength(1);
    // Another address in the same row is another target, and gets nothing of it.
    await scope([target("host", "10.42.16.25")]);
    const all = await keptIn(db, engagementId);
    expect((await targets()).some((t) => all.has(t))).toBe(false);
    // Put back, it has what was approved.
    await scope([PORTAL_TARGET]);
    expect((await targets()).every((t) => all.has(t))).toBe(true);
  });

  it("asks once about a change that somebody said no to, and never takes over what is written here", async () => {
    await report("ServiceNow", { type: "ip", value: PORTAL, environment: "Production" }, 1, aster, "plugin");
    await take(["environment"]);
    await report("ServiceNow", { type: "ip", value: PORTAL, environment: "Staging" }, 2, aster, "plugin");
    expect(await news("environment")).toBe(true);
    const live = (await says()).filter((l) => l.field === "environment");
    await decline(db, { engagementId, target: targetOf(PORTAL_TARGET), live });
    expect(await news("environment")).toBe(false);
    expect((await kept("environment"))?.taken?.text).toBe("Production");
    await report("ServiceNow", { type: "ip", value: PORTAL, environment: "Test" }, 3, aster, "plugin");
    expect(await news("environment")).toBe(true);

    const at = { engagementId, target: targetOf(PORTAL_TARGET), asset: await asset(), field: "environment", byId: person };
    await correct(db, { ...at, value: "Development", text: "Development" });
    expect(await kept("environment")).toMatchObject({ taken: { text: "Production" }, written: { text: "Development" } });
    await report("ServiceNow", { type: "ip", value: PORTAL, environment: "Development" }, 4, aster, "plugin");
    expect(await news("environment")).toBe(false);
    await correct(db, { ...at, value: null, text: "" });
    expect(await kept("environment")).toMatchObject({ taken: { text: "Production" }, written: null });
  });

  it("gives back only the tags that somebody added, not those copied from the inventory", async () => {
    await report("ServiceNow", { type: "ip", value: PORTAL, tags: ["Production", "Web"] }, 1, aster, "plugin");
    await scope([PORTAL_TARGET]);
    await take(["tags"]);
    await savePolicy(db, { customerId: null, set: { engagements: { mode: "auto" } }, reset: [] });
    const giving = await givingOf(db, "engagement", await engagement());
    const back = async () => (await saidInScope(db, await engagement(), giving)).flatMap((s) => s.values.map((v) => v.value));
    const at = { engagementId, target: targetOf(PORTAL_TARGET), asset: await asset(), byId: person, field: "tags" };
    // One less says nothing: tags are only added.
    await correct(db, { ...at, value: ["production"], text: "production" });
    expect(await back()).toEqual([]);
    await correct(db, { ...at, value: ["production", "Payments"], text: "production, Payments" });
    expect(await back()).toEqual([["Payments"]]);
    // Also when somebody sends all of it.
    await give(db, { from: "engagement", giving, engagement: await engagement(), byId: person }, [{ assetId: at.asset.id, values: { tags: ["production", "Payments"] } }]);
    const said = await db.InventoryFact.where((f) => f.source.some({ kind: "engagement" })).all();
    expect(said.map((f) => f.value)).toEqual([["Payments"]]);
    expect(((await asset()).tags as string[]).toSorted()).toEqual(["Payments", "Production", "Web"]);
    expect(await back()).toEqual([]);
  });

  it("gives back only what somebody corrected, never what came from the inventory", async () => {
    await report("ServiceNow", { type: "ip", value: PORTAL, environment: "Production", system: "Platform", team: "Cloud" }, 1, aster, "plugin");
    await scope([PORTAL_TARGET]);
    await take(["environment", "system", TEAM_FIELD]);
    await db.ScopeItem.where({ engagementId }).updateFirst({ systemId: systems.Platform });
    const giving = async () => givingOf(db, "engagement", await engagement());
    const back = async () => (await saidInScope(db, await engagement(), await giving())).flatMap((s) => s.values.map((v) => [v.field, v.value]));
    const facts = () => db.InventoryFact.where((f) => f.source.some({ kind: "engagement" })).all();

    // Off until somebody turns it on, also with something to say.
    const at = { engagementId, target: targetOf(PORTAL_TARGET), asset: await asset(), byId: person };
    await correct(db, { ...at, field: OWNER_FIELD, value: [{ user: person }], text: "Kari Nes" });
    await followEngagement(db, engagementId);
    expect(await facts()).toEqual([]);

    await savePolicy(db, { customerId: null, set: { engagements: { mode: "auto" } }, reset: [] });
    expect(await back()).toEqual([[OWNER_FIELD, [{ user: person }]]]);
    // The inventory moves on. What this engagement copied before is old news, and isn't a correction.
    await report("ServiceNow", { type: "ip", value: PORTAL, environment: "Staging", system: "Customer experience" }, 2, aster, "plugin");
    expect(await back()).toEqual([[OWNER_FIELD, [{ user: person }]]]);
    await followEngagement(db, engagementId);
    expect((await facts()).map((f) => [f.field, f.value])).toEqual([[OWNER_FIELD, [{ user: person }]]]);
    expect(await asset()).toMatchObject({ environment: "Staging", systemId: systems["Customer experience"] });
    expect(await back()).toEqual([]);

    // A correction in place of something that is there waits for somebody, at once or not.
    await correct(db, { ...at, field: "environment", value: "Test", text: "Test" });
    await followEngagement(db, engagementId);
    expect(await asset()).toMatchObject({ environment: "Staging" });
    const [question] = await db.InventoryProposal.where({ state: "open", what: "environment" }).all();
    expect(question).toMatchObject({ suggested: "Test" });
    // The setting is turned off before anybody answers, so the answer comes too late.
    await savePolicy(db, { customerId: null, set: { engagements: { mode: "off" } }, reset: [] });
    await decide(db, question!, { do: "accept" }, { byId: person });
    expect(await asset()).toMatchObject({ environment: "Staging" });
    expect(there(await db.InventoryProposal.first({ id: question!.id })).state).toBe("outdated");
  });

  it("asks about what only this engagement said when it is cancelled, and gives nothing before it has started", async () => {
    await report("Nmap", { type: "ip", value: PORTAL }, 1);
    await scope([PORTAL_TARGET]);
    await savePolicy(db, { customerId: null, set: { engagements: { mode: "auto" } }, reset: [] });
    await correct(db, { engagementId, target: targetOf(PORTAL_TARGET), asset: await asset(), field: "environment", value: "Test", text: "Test", byId: person });
    await db.Engagement.where({ id: engagementId }).updateFirst({ status: "planned" });
    await followEngagement(db, engagementId);
    expect((await asset()).environment).toBe("");
    await db.Engagement.where({ id: engagementId }).updateFirst({ status: "delivered" });
    await followEngagement(db, engagementId);
    expect((await asset()).environment).toBe("Test");
    expect(await doubtEngagement(db, engagementId)).toBe(1);
    expect((await asset()).environment).toBe("Test");
    expect(await db.InventoryProposal.where({ state: "open" }).all()).toMatchObject([{ what: "environment", reason: "unsupported", current: "Test" }]);
  });
});
