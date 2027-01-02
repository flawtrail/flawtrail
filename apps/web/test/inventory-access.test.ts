import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "@flawtrail/core";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { closeDb, count, json, there } from "@flawtrail/db";
import { addInventoryDefaults, mergeAssets, savePolicy, sourceFor, takeIn, withRules, type Delivery } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";

// What people learn of the asset inventory at its edges: a number, a name in a list of what happened, or another refusal than
// usual tells as much as a page. Against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_inv_access_test");
const { account, ask, emptied, told } = await import("./endpoints");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });
const PORTAL = "10.42.16.24";
const OTHER = "10.42.16.99";
const HIDDEN = "10.42.99.7";

describe.skipIf(!process.env.TEST_DATABASE_URL)("without all of the inventory", () => {
  let aster: string;
  let portal: string;
  let other: string;
  let hidden: string;
  let theirs: string;

  const give = async (assets: AssetReport[], more: Partial<Delivery> = {}) =>
    takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap", { ...usualRules("import"), exposure: "auto" }), customerId: aster, assets, ...more });
  const asset = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key }).first());
  const finding = async (engagement: string, more: object = {}) => {
    const theme = (await db.Theme.first({ name: "Plain" })) ?? (await db.Theme.create({ name: "Plain", draft: json({}) }));
    const e = (await db.Engagement.first({ code: engagement })) ?? (await db.Engagement.create({ code: engagement, title: "Customer portal", type: "web_app", status: "active", customerId: aster, themeId: theme.id, createdById: "lead" }));
    return db.Finding.create({ engagementId: e.id, title: "Password reset link can be used twice", severity: "high", state: "ready", createdById: "lead", ...more });
  };

  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("lead", ["engagements.view_all", "engagements.manage", "findings.write", "systems.view_all", "inventory.view_all", "inventory.edit", "inventory.review", "inventory.manage"]);
    // Sees what belongs to a system they answer for, and may do everything there.
    await role("part", ["findings.write", "inventory.view", "inventory.edit", "inventory.review"]);
    await role("tester", ["engagements.view_all", "findings.write"]);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    for (const id of ["lead", "part", "tester"]) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId: id });
    await db.System.create({ key: "PORTAL", name: "Customer portal", customerId: aster, owners: (o) => o.create([{ userId: "part" }]) });
    theirs = (await db.System.create({ key: "PAYROLL", name: "Payroll", customerId: aster })).id;
    await give([
      { type: "ip", value: PORTAL, hostname: "portal-01", system: "PORTAL", services: [{ port: 443, name: "https" }] },
      { type: "ip", value: OTHER, system: "PORTAL", services: [{ port: 443, name: "https" }] },
      { type: "ip", value: HIDDEN, system: "PAYROLL" },
    ]);
    [portal, other, hidden] = [(await asset(PORTAL)).id, (await asset(OTHER)).id, (await asset(HIDDEN)).id];
  });
  afterAll(() => closeDb());

  it("nobody adds what they can't see: it could be there", async () => {
    const add = (as: string, value: string) => ask("inventory/assets/index.post", { as, body: { customer: aster, asset: { type: "ip", value } } });
    for (const value of [HIDDEN, "10.42.99.8"]) await expect(add("part", value), value).rejects.toMatchObject(refused(403));
    await expect(ask("inventory/import/index.get", { as: "part", query: { customer: aster } })).rejects.toMatchObject(refused(403));
    expect(await count(db.InventoryAsset.where({ customerId: aster, type: "ip" }))).toBe(3);
    await add("lead", "10.42.99.8");
    expect(await count(db.InventoryAsset.where({ customerId: aster, type: "ip" }))).toBe(4);
  });

  it("merging counts the findings one may open, and no others", async () => {
    // One of an engagement that this person is on, and one of an engagement that they don't know of.
    const [open, secret] = [await finding("ASTER-1"), await finding("ASTER-2")];
    await db.EngagementMember.create({ engagementId: open.engagementId, userId: "part", role: "tester" });
    for (const f of [open, secret]) await db.InventoryFinding.create({ key: `${f.id}:${other}::`, findingId: f.id, assetId: other, createdById: "lead" });
    const look = (as: string) => ask("inventory/assets/[id]/merge/index.get", { as, id: portal, query: { with: other } });
    expect((await look("lead")).comes.findings).toBe(2);
    expect((await look("part")).comes.findings).toBe(1);

    const { mergeId } = await mergeAssets(db, portal, other, { byId: "lead", why: "" } as Parameters<typeof mergeAssets>[3]);
    await db.InventoryFinding.where((l) => l.findingId.in([open.id, secret.id])).deleteAndCount();
    const back = (as: string) => ask("inventory/merges/[id]/index.get", { as, id: mergeId });
    expect((await back("lead")).lost.findings).toBe(2);
    expect((await back("part")).lost.findings).toBe(1);
  });

  it("what happened to a finding names an asset only for who sees that asset", async () => {
    const f = await finding("ASTER-1", { number: 1 });
    await ask("findings/[id]/assets/index.post", { as: "lead", id: f.id, body: { assetId: hidden } });
    const [{ action, metadata }] = told.mock.calls[0] as [{ action: string; metadata: object }];
    expect({ action, metadata }).toEqual({ action: "linked_asset", metadata: { asset: hidden } });
    await db.ActivityEvent.create({ actorId: "lead", action, entityType: "finding", entityId: f.id, engagementId: f.engagementId, findingId: f.id, metadata: json(metadata) });
    const { feed } = await import("../server/utils/feed");
    const said = async (as: string) => JSON.stringify(await feed((a) => a.findingId.eq(f.id), { view: "full", user: await account(as) }));
    expect(await said("lead")).toContain(HIDDEN);
    const tester = await said("tester");
    expect(tester).toContain("linked_asset");
    expect(tester).not.toContain(HIDDEN);
  });

  it("a finding says nothing of assets that aren't there yet, or of systems one can't open", async () => {
    await savePolicy(db, { customerId: null, set: { findings: { mode: "review", creates: true } }, reset: [] });
    const f = await finding("ASTER-1", { number: 1, affected: [PORTAL, "10.42.99.8"], systemId: theirs });
    await db.EngagementMember.create({ engagementId: f.engagementId, userId: "part", role: "tester" });
    await db.InventoryFinding.create({ key: `${f.id}:${portal}::`, findingId: f.id, assetId: portal, createdById: "lead" });
    const look = (as: string) => ask("findings/[id]/inventory/index.get", { as, id: f.id });
    const all = await look("lead");
    expect(all.fresh).not.toEqual([]);
    expect(JSON.stringify(all)).toContain("Payroll");
    const part = await look("part");
    expect(part.assets.map((a: { key: string }) => a.key)).toEqual([PORTAL]);
    expect(part.fresh).toEqual([]);
    expect(JSON.stringify(part)).not.toContain("Payroll");
  });

  it("an import is followed only for as long as one is let in to that customer", async () => {
    const job = await db.Job.create({ type: "inventory-import", payload: json({ customerId: aster, sourceId: "gone", fileId: "gone", format: "nmap" }), createdById: "lead" });
    expect(await ask("inventory/import/[id].get", { as: "lead", id: job.id })).toMatchObject({ job: job.id });
    await db.User.where({ id: "lead" }).updateAndCount({ someCustomers: true });
    await expect(ask("inventory/import/[id].get", { as: "lead", id: job.id })).rejects.toMatchObject(refused(404));
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("a source of the inventory", () => {
  let aster: string;
  let orbit: string;
  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    await db.Role.create({ id: "lead", key: "lead", name: "lead", permissions: ["inventory.view_all", "inventory.edit", "inventory.manage"] });
    await db.Role.create({ id: "tester", key: "tester", name: "tester", permissions: ["inventory.view_all", "inventory.edit"] });
    for (const id of ["lead", "tester"]) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId: id });
    [aster, orbit] = [(await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id, (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id];
  });

  it("adds nothing while it is paused, whoever sends it", async () => {
    const source = await sourceFor(db, "import", "import:nmap", "Nmap");
    await ask("inventory/sources/[id]/state.post", { as: "lead", id: source.id, body: { state: "paused" } });
    const paused = withRules(there(await db.InventorySource.first({ id: source.id })));
    await expect(takeIn(db, { source: paused, customerId: aster, assets: [{ type: "ip", value: PORTAL }] })).rejects.toThrow("Nmap is paused");
    expect(await count(db.InventoryAsset.where({ customerId: aster }))).toBe(0);
    await ask("inventory/sources/[id]/state.post", { as: "lead", id: source.id, body: { state: "active" } });
    await takeIn(db, { source: withRules(there(await db.InventorySource.first({ id: source.id }))), customerId: aster, assets: [{ type: "ip", value: PORTAL }] });
    expect(await count(db.InventoryAsset.where({ customerId: aster, type: "ip" }))).toBe(1);
  });

  it("isn't let in to a customer again by a new key, when an administrator took that one away", async () => {
    const { checkInventories, letSourceIn } = await import("../server/utils/key-inventories");
    const key = async (as: string, of: string[]) => {
      await checkInventories(await account(as), ["inventory"], of, "recon");
      await letSourceIn(db, { id: "recon", name: "Recon agent" }, ["inventory"], of);
    };
    const reaches = async () => withRules(there(await db.InventorySource.first({ key: "agent:recon" }))).may.customers.toSorted();
    // Until somebody chose, a key brings its customers with it.
    await key("tester", [aster]);
    await key("tester", [orbit]);
    expect(await reaches()).toEqual([aster, orbit].sort());
    const { id, ...source } = withRules(there(await db.InventorySource.first({ key: "agent:recon" })));
    await ask("inventory/sources/[id]/rules.put", { as: "lead", id, body: { ...source.may, customers: [aster] } });
    await expect(key("tester", [orbit])).rejects.toMatchObject(refused(403, "administrator chose"));
    await key("tester", [aster]);
    expect(await reaches()).toEqual([aster]);
    // Whoever manages the inventory can.
    await key("lead", [orbit]);
    expect(await reaches()).toEqual([aster, orbit].sort());
  });
});
