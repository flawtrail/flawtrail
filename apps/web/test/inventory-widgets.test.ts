import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardLayout, OwnWidgetId, Permission } from "@flawtrail/core";
import { usualRules, type AssetReport, type SourceKind } from "@flawtrail/core/inventory";
import { closeDb, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, deliver, mergeAssets, savePolicy, sourceFor, takeIn, type Delivery } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";

// The asset inventory on the home page: of every inventory somebody sees, with the numbers of the lists behind it, and
// nothing of what they don't see. Against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_inv_widgets_test");
const { account, ask, emptied } = await import("./endpoints");
const { loadWidgets } = await import("../server/utils/dashboard");
const { waitingFor } = await import("../server/utils/home");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const IDS = ["assetChanges", "newAssets", "exposed", "certificates", "assetReview"] as const satisfies OwnWidgetId[];
/** What the home page answers, asked the way it asks. */
const home = async (as: string, ids: readonly OwnWidgetId[] = IDS) => (await ask("home.get", { as, query: { widgets: ids.join() } })).widgets as Partial<Awaited<ReturnType<typeof loadWidgets>>>;
const certificate = (name: string, days: number) => ({ sha256: name.length.toString(16).padStart(2, "0").repeat(32), subject: `CN=${name}`, issuer: "CN=Example Trust R11", names: [name], notBefore: ago(300).toISOString(), notAfter: ago(-days).toISOString() });

describe.skipIf(!process.env.TEST_DATABASE_URL)("the asset inventory on the home page", () => {
  let aster: string;
  let orbit: string;

  const source = (kind: SourceKind, key: string, name: string) => sourceFor(db, kind, key, name, { ...usualRules(kind), customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" });
  /** As if it had come in then. */
  const give = async (customerId: string | null, assets: AssetReport[], more: Partial<Delivery> & { days?: number; name?: string } = {}) => {
    const { days = 0, name = "Nmap", ...rest } = more;
    const before = new Set((await db.InventoryAsset.select("id").all()).map((a) => a.id));
    await takeIn(db, { source: await source("import", `import:${name}`, name), customerId, assets: assets.map((a) => ({ observedAt: ago(days).toISOString(), ...a })), ...rest });
    const fresh = (await db.InventoryAsset.select("id").all()).flatMap((a) => (before.has(a.id) ? [] : [a.id]));
    await db.run(sql`UPDATE "InventoryAsset" SET "firstSeenAt" = ${ago(days)} WHERE id = ANY(${fresh}::text[])`);
    if (days) await db.run(sql`UPDATE "InventoryChange" SET at = ${ago(days)} WHERE at > ${ago(0.01)}`);
  };
  const asset = async (customerId: string | null, key: string) => there(await db.InventoryAsset.where({ customerId, key }).first());
  const keys = (items: { key: string }[] | undefined) => items?.map((a) => a.key);

  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("lead", ["findings.write", "systems.view_all", "inventory.view", "inventory.view_all", "inventory.edit", "inventory.review", "inventory.manage"]);
    await role("part", ["findings.write", "inventory.view", "inventory.review"]);
    await role("customer", ["inventory.view", "inventory.view_all", "inventory.review"]);
    await role("tester", ["findings.write", "engagements.view_all"]);
    [aster, orbit] = [(await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id, (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id];
    for (const id of ["lead", "part", "tester"]) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId: id });
    // Works for one customer only, with all rights there.
    await db.User.create({ id: "one", email: "one@fjord.example", name: "one", roleId: "lead", someCustomers: true });
    await db.CustomerStaff.create({ userId: "one", customerId: aster });
    await db.User.create({ id: "ingrid", email: "ingrid@aster.example", name: "Ingrid", roleId: "customer", customerId: aster });
    await db.System.create({ key: "PORTAL", name: "Customer portal", customerId: aster, owners: (o) => o.create([{ userId: "part" }]) });

    await give(aster, [
      { type: "ip", value: "10.42.16.24", hostname: "portal-01", system: "PORTAL", exposure: [{ level: "exposed" }], services: [{ port: 443, name: "https", product: "nginx", version: "1.26" }], certificates: [certificate("portal.aster.example", 12)] },
      { type: "ip", value: "10.42.16.99", exposure: [{ level: "internal" }], certificates: [certificate("old.aster.example", -3), certificate("later.aster.example", 90)] },
      { type: "network", value: "10.42.16.0/24" },
    ], { days: 60 });
    await give(aster, [{ type: "ip", value: "192.0.2.10", exposure: [{ level: "exposed" }] }], { days: 3 });
    await give(orbit, [{ type: "domain", value: "orbit.example" }, { type: "ip", value: "10.42.16.24", exposure: [{ level: "exposed" }] }], { days: 2 });
    await give(null, [{ type: "ip", value: "198.51.100.7" }], { days: 1 });
    await give(aster, [{ type: "ip", value: "10.42.16.24", services: [{ port: 443, name: "https", product: "nginx", version: "1.28" }] }], { days: 0.5 });
  });
  afterAll(() => closeDb());

  it("covers every inventory somebody sees, and says whose an asset is", async () => {
    const { newAssets, exposed, certificates, assetChanges } = await home("lead");
    expect(newAssets).toMatchObject({ of: null, total: 4 });
    expect(newAssets!.items.map((a) => [a.key, a.whose?.name])).toEqual([["198.51.100.7", ""], ["10.42.16.24", "Orbit AS"], ["orbit.example", "Orbit AS"], ["192.0.2.10", "Aster AS"]]);
    expect(exposed).toMatchObject({ of: null, counts: { exposed: 3, internal: 1, unknown: 1 }, found: 2, items: [], ownerless: null });
    expect(exposed!.each.map((w) => [w.name, w.exposed, w.found])).toEqual([["Aster AS", 2, 1], ["Orbit AS", 1, 1]]);
    expect(certificates).toMatchObject({ expired: 1, soon: 1 });
    expect(certificates!.items.map((c) => [c.names[0], c.asset.key, c.asset.whose?.name])).toEqual([["old.aster.example", "10.42.16.99", "Aster AS"], ["portal.aster.example", "10.42.16.24", "Aster AS"]]);
    expect(assetChanges!.map((c) => [c.asset.key, c.change.kind, c.change.source?.name, c.more])).toEqual([["10.42.16.24", "service", "Nmap", 0]]);
  });

  it("is of one customer for whoever works for that one, with the numbers of its lists", async () => {
    const { newAssets, exposed, assetChanges } = await home("one");
    expect(newAssets).toMatchObject({ of: aster, total: 1 });
    expect(newAssets!.items[0]).toMatchObject({ key: "192.0.2.10", whose: null });
    expect(exposed).toMatchObject({ of: aster, counts: { exposed: 2, internal: 1, unknown: 0 }, found: 1, each: [], ownerless: 2 });
    expect(keys(exposed!.items)).toEqual(["192.0.2.10"]);
    expect(assetChanges).toHaveLength(1);
    const total = async (filters: object) => (await ask("inventory/assets/index.get", { as: "one", query: { customer: aster, tab: "hosts", ...filters } })).total;
    expect(await total({ exposure: "exposed" })).toBe(exposed!.counts.exposed);
    expect(await total({ exposure: "exposed", owner: "none" })).toBe(exposed!.ownerless);
    expect(await total({ first: newAssets!.days })).toBe(newAssets!.total);
  });

  it("is only of the assets of their systems for whoever sees no more", async () => {
    await give(aster, [{ type: "ip", value: "10.42.16.99", tags: ["Office"] }], { days: 0.1 });
    const mine = await home("part");
    expect(JSON.stringify(mine)).not.toMatch(/10\.42\.16\.99|192\.0\.2\.10|198\.51\.100\.7|Orbit/);
    expect(mine.newAssets!.total).toBe(0);
    expect(mine.exposed!.counts).toEqual({ exposed: 1, restricted: 0, internal: 0, unknown: 0 });
    expect(keys(mine.assetChanges!.map((c) => c.asset))).toEqual(["10.42.16.24"]);
    expect(mine.certificates).toMatchObject({ expired: 0, soon: 1 });
  });

  it("tells somebody at a customer nothing of sources, changes or owners", async () => {
    const theirs = await home("ingrid");
    expect(Object.keys(theirs).sort()).toEqual(["certificates", "exposed", "newAssets"]);
    expect(theirs.exposed).toMatchObject({ of: aster, counts: { exposed: 2 }, ownerless: null });
    expect(JSON.stringify(theirs)).not.toMatch(/Nmap|Orbit|198\.51\.100\.7/);
  });

  it("isn't there for whoever sees no inventory", async () => {
    expect(await home("tester")).toEqual({});
    const kept: DashboardLayout = { main: [{ id: "newAssets" }], side: [] };
    await ask("home/layout.put", { as: "tester", body: { layout: kept } });
    expect(JSON.stringify(await ask("home.get", { as: "tester", query: {} }))).not.toContain("newAssets");
  });

  it("leaves out what the lists leave out", async () => {
    const [kept, gone] = [await asset(aster, "10.42.16.24"), await asset(aster, "192.0.2.10")];
    await mergeAssets(db, kept.id, gone.id, { byId: "lead", why: "" } as Parameters<typeof mergeAssets>[3]);
    const { policy } = await ask("inventory/settings/index.get", { as: "lead", query: { customer: orbit } });
    await savePolicy(db, { customerId: orbit, set: { "types.domain": { ...policy["types.domain"], shown: false } }, reset: [] });
    await db.InventoryAsset.where({ customerId: null }).updateAndCount({ state: "archived" });
    const { newAssets } = await home("lead", ["newAssets"]);
    expect(keys(newAssets!.items)).toEqual(["10.42.16.24"]);
    expect(newAssets!.total).toBe(1);
    // Nothing of a customer that was put away.
    await db.Customer.where({ id: orbit }).updateAndCount({ archived: true });
    expect((await home("lead", ["newAssets"])).newAssets!.total).toBe(0);
  });

  it("a big import doesn't push what else happened off the list", async () => {
    const many = Array.from({ length: 40 }, (_, i) => `10.42.20.${i + 1}`);
    await give(orbit, many.map((value) => ({ type: "ip", value, services: [{ port: 22, name: "ssh", product: "OpenSSH", version: "9.7" }] })), { days: 40 });
    await deliver(db, { source: await source("import", "import:Nmap", "Nmap"), customerId: orbit, externalId: "orbit-2", assets: many.map((value) => ({ type: "ip", value, services: [{ port: 22, name: "ssh", product: "OpenSSH", version: "9.9" }] })) });
    const { assetChanges } = await home("lead", ["assetChanges"]);
    expect(assetChanges).toHaveLength(5);
    expect(assetChanges!.filter((c) => c.asset.whose?.name === "Orbit AS")).toHaveLength(4);
    expect(assetChanges!.at(-1)!.asset).toMatchObject({ key: "10.42.16.24", whose: { name: "Aster AS" } });
    // Together with nothing else they fill it.
    expect(new Set(assetChanges!.map((c) => c.asset.id)).size).toBe(5);
  });

  it("what waits for an answer is counted by who asks, for whoever may answer", async () => {
    const careful = await sourceFor(db, "agent", "agent:fuzzer", "Fuzzer CI", { ...usualRules("agent"), customers: ["*"], creates: "review" });
    for (const [customerId, assets] of [[aster, ["192.0.2.50", "192.0.2.51"]], [orbit, ["192.0.2.60"]]] as const) await takeIn(db, { source: careful, customerId, assets: assets.map((value) => ({ type: "ip" as const, value })) });
    const { assetReview } = await home("lead", ["assetReview"]);
    expect(assetReview).toMatchObject({ of: null, total: 3 });
    expect(assetReview!.items.map((s) => [s.whose.name, s.name, s.count, s.kinds])).toEqual([["Aster AS", "Fuzzer CI", 2, [{ kind: "new", count: 2 }]], ["Orbit AS", "Fuzzer CI", 1, [{ kind: "new", count: 1 }]]]);
    expect((await home("one", ["assetReview"])).assetReview).toMatchObject({ of: aster, total: 2 });
    // New assets aren't theirs yet, so there is nothing to answer.
    expect((await home("part", ["assetReview"])).assetReview).toMatchObject({ total: 0, items: [] });
    expect(await home("ingrid", ["assetReview"])).toEqual({});
  });

  it("is quiet with an empty inventory", async () => {
    await db.run(sql`TRUNCATE "InventoryAsset", "InventoryCertificate" CASCADE`);
    const nothing = await home("lead");
    expect(nothing.assetChanges).toEqual([]);
    expect(nothing).toMatchObject({ newAssets: { total: 0, items: [] }, exposed: { found: 0, each: [] }, certificates: { items: [] }, assetReview: { items: [] } });
    expect(await loadWidgets(await waitingFor(await account("tester")), ["newAssets"])).toMatchObject({ newAssets: { total: 0 } });
  });
});
