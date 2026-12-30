import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, sql, there } from "@flawtrail/db";
import {
  addInventoryDefaults, allPolicies, changeField, deleteField, deleteInventoryOf, thinInventoryOf, fieldImpact, fieldUse, inventoryPolicy, orderFields, policyImpact, queueInventoryTidy, readFieldInput, savePolicy, setState, sourceFor, takeIn, tidyInventory,
  asField, byHand, type Delivery, type Source,
} from "@flawtrail/db/inventory";
import { partOf, type AssetFieldInput, type AssetReport, type PolicyPart, type SourceKind, type SourceRules } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// The settings of the asset inventory: that they are kept as what is different for a customer, that what is there
// follows them, and that no value is lost when a field is changed. Against a real PostgreSQL in a database of its own.

await testDatabase("_inv_settings_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const trusted: Partial<SourceRules> = { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" };
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

describe.skipIf(!process.env.TEST_DATABASE_URL)("the inventory's settings", () => {
  let aster: string;
  let orbit: string;
  let scan: Source;
  const source = (key: string, kind: SourceKind = "import", rules: Partial<SourceRules> = trusted) => sourceFor(db, kind, key, key, rules);
  const give = (assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: scan, customerId: aster, assets, ...more });
  const asset = async (key: string, customerId: string | null = aster) => there(await db.InventoryAsset.where({ customerId, key }).first());
  const field = async (key: string) => asField(there(await db.FieldDefinition.where({ entity: "asset", key }).first()));
  const input = (f: Partial<AssetFieldInput> & { key: string; label: string }): AssetFieldInput => {
    const r = readFieldInput(f);
    if ("error" in r) throw new Error(r.error);
    return r.field;
  };
  const make = async (f: Partial<AssetFieldInput> & { key: string; label: string }) => {
    const { preset, rules, ...rest } = input(f);
    return db.FieldDefinition.create({ entity: "asset", ...rest, preset: json((preset ?? null) as never), rules: json(rules) });
  };
  const part = async (customerId: string | null, p: PolicyPart) => partOf(await inventoryPolicy(db, customerId), p);
  const history = (id: string) => db.InventoryChange.where({ assetId: id }).orderBy([(c) => c.at.desc(), (c) => c.id.desc()]).all();

  beforeAll(async () => {
    process.env.SECRETS_KEY = "a-key-for-tests-only-of-more-than-32-characters";
  });
  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    scan = await source("import:nmap");
  });

  describe("for everybody and for one customer", () => {
    const five = { keep: "changes", changes: 5, months: 12 };

    it("keeps only what is different for a customer, and goes back to the usual", async () => {
      await savePolicy(db, { customerId: null, set: { history: { keep: "changes", changes: 50, months: 12 } } });
      const own = await savePolicy(db, { customerId: aster, set: { history: five, tags: await part(null, "tags") } });
      expect(own.changed).toEqual(["history"]);
      expect(there(await db.InventoryPolicy.first({ id: aster })).data).toEqual({ history: five });

      // A change for everybody reaches the one that has nothing of its own.
      await savePolicy(db, { customerId: null, set: { history: { keep: "months", changes: 50, months: 6 } } });
      expect(await part(aster, "history")).toEqual(five);
      expect(await part(orbit, "history")).toMatchObject({ keep: "months", months: 6 });

      expect((await savePolicy(db, { customerId: aster, set: {}, reset: ["history"] })).changed).toEqual(["history"]);
      expect(await part(aster, "history")).toMatchObject({ keep: "months", months: 6 });
      expect(await db.InventoryPolicy.first({ id: aster })).toBeNull();
    });

    it("treats each kind of asset as a choice of its own", async () => {
      const ip = { ...(await part(null, "types.ip") as object), staleDays: 7 };
      await savePolicy(db, { customerId: aster, set: { "types.ip": ip } });
      expect(await part(aster, "types.ip")).toMatchObject({ staleDays: 7 });
      expect(await part(aster, "types.domain")).toEqual(await part(null, "types.domain"));
      // The same as for everybody again is nothing of its own.
      await savePolicy(db, { customerId: aster, set: { "types.ip": await part(null, "types.ip") } });
      expect(await db.InventoryPolicy.first({ id: aster })).toBeNull();
    });

    it("refuses what isn't a setting, and says which", async () => {
      await expect(savePolicy(db, { customerId: null, set: { history: { keep: "changes", changes: 0, months: 12 } } })).rejects.toThrow(/history\.changes/);
      await expect(savePolicy(db, { customerId: null, set: { "types.ip": { columns: ["nonsense"] } } })).rejects.toThrow(/types\.ip\.columns/);
      expect(await part(null, "history")).toMatchObject({ changes: 100 });
    });

    it("lets findings and engagements give only what they have", async () => {
      const findings = await part(null, "findings") as object;
      const engagements = await part(null, "engagements") as object;
      const save = (set: Record<string, unknown>) => savePolicy(db, { customerId: null, set: set as never });
      await expect(save({ findings: { ...findings, fields: ["hostname", "criticality"] } })).rejects.toThrow("A finding can't give “criticality”");
      await expect(save({ engagements: { ...engagements, fields: ["system", "software"] } })).rejects.toThrow("An engagement can't give “software”");
      await save({ findings: { ...findings, fields: ["software", "tags"] }, engagements: { ...engagements, fields: ["system", "criticality"] } });
      // One that is put away later is no reason to refuse the settings that name it.
      await db.FieldDefinition.where({ entity: "asset", key: "criticality" }).updateFirst({ archivedAt: new Date() });
      expect((await save({ engagements: { ...engagements, fields: ["criticality"] } })).changed).toEqual(["engagements"]);
    });
    it("lets two administrators change different parts at the same time", async () => {
      await Promise.all([savePolicy(db, { customerId: null, set: { history: five } }), savePolicy(db, { customerId: null, set: { records: { keep: false, maxKb: 64, months: 3 } } }), savePolicy(db, { customerId: null, set: { exposure: { staleDays: 10, publicIsExposed: false } } })]);
      expect(await inventoryPolicy(db, null)).toMatchObject({ history: five, records: { keep: false }, exposure: { staleDays: 10 } });
    });
  });

  describe("the history", () => {
    const renamed = async (n: number, more: Partial<Delivery> = {}) => {
      for (let i = 0; i < n; i++) await give([{ type: "ip", value: "10.42.16.24", os: `Linux ${i}`, observedAt: new Date(Date.now() - (n - i) * 60_000).toISOString() }], more);
    };

    it("says what a shorter one deletes before anything is saved, and deletes just that", async () => {
      await renamed(9);
      await renamed(9, { customerId: orbit });
      const a = await asset("10.42.16.24");
      const all = await history(a.id);
      expect(all).toHaveLength(9);
      const change = { customerId: null, set: { history: { keep: "changes", changes: 5, months: 12 } } } as const;
      expect((await policyImpact(db, change)).history).toEqual({ changes: 8, assets: 2, since: expect.any(String) });
      expect(await count(db.InventoryChange.where({ customerId: aster }))).toBe(9);

      // Orbit keeps everything, so only Aster's goes.
      await savePolicy(db, { customerId: orbit, set: { history: { keep: "all", changes: 100, months: 12 } } });
      expect((await policyImpact(db, change)).history).toMatchObject({ changes: 4, assets: 1 });
      await savePolicy(db, change);
      expect((await tidyInventory(db)).changes).toBe(4);
      expect((await history(a.id)).map((c) => c.id)).toEqual(all.slice(0, 5).map((c) => c.id));
      expect(await count(db.InventoryChange.where({ customerId: orbit }))).toBe(9);
      // What it is now, and since when, isn't in the history.
      expect(await asset("10.42.16.24")).toMatchObject({ os: "Linux 8", firstSeenAt: a.firstSeenAt });
      expect((await policyImpact(db, { customerId: null, set: { history: { keep: "all", changes: 5, months: 12 } } })).history.changes).toBe(0);
    });

    it("counts months too", async () => {
      await renamed(3);
      const a = await asset("10.42.16.24");
      const [, , first] = await history(a.id);
      await db.InventoryChange.where({ id: first!.id }).updateAndCount({ at: new Date(Date.now() - 200 * DAY) });
      const change = { customerId: aster, set: { history: { keep: "months", changes: 100, months: 6 } } } as const;
      expect((await policyImpact(db, change)).history).toMatchObject({ changes: 1, assets: 1 });
      await savePolicy(db, change);
      await tidyInventory(db);
      expect(await history(a.id)).toHaveLength(2);
    });
  });

  describe("the daily tidying", () => {
    it("puts away what nobody has seen for long, says so, and lets it come back", async () => {
      await give([{ type: "ip", value: "10.42.16.24", observedAt: daysAgo(100), services: [{ port: 22 }] }, { type: "ip", value: "10.42.16.25", observedAt: daysAgo(3) }]);
      await takeIn(db, { source: await byHand(db), customerId: aster, assets: [{ type: "device", value: "Printer" }], byId: "somebody", held: true, observedAt: new Date(Date.now() - 400 * DAY) });
      const set = { "types.ip": { ...(await part(null, "types.ip") as object), archiveDays: 90 }, "types.device": { ...(await part(null, "types.device") as object), archiveDays: 90 } };
      expect((await policyImpact(db, { customerId: null, set })).archive).toBe(1);
      await savePolicy(db, { customerId: null, set });
      expect((await tidyInventory(db)).archived).toBe(1);
      const gone = await asset("10.42.16.24");
      expect(gone.state).toBe("archived");
      expect((await history(gone.id))[0]).toMatchObject({ kind: "state", what: "unseen", before: "active", after: { state: "archived", days: 90 }, byId: null });
      expect((await asset("10.42.16.25")).state).toBe("active");
      // Nothing ever looks for what somebody typed in.
      expect((await asset("printer")).state).toBe("active");
      expect(there(await db.ActivityEvent.where({ action: "archived_asset" }).first())).toMatchObject({ actorId: null, entityType: "inventory", metadata: { name: "10.42.16.24", count: 1 } });
      expect((await tidyInventory(db)).archived).toBe(0);

      await give([{ type: "ip", value: "10.42.16.24", observedAt: daysAgo(0) }]);
      expect((await asset("10.42.16.24")).state).toBe("active");
      // What a person put away stays there.
      await setState(db, [await asset("10.42.16.25")], "archived", { byId: null, sourceId: scan.id });
      await give([{ type: "ip", value: "10.42.16.25" }]);
      expect((await asset("10.42.16.25")).state).toBe("archived");
    });

    it("makes unknown again what nobody confirmed, but not what a person holds", async () => {
      await give([
        { type: "ip", value: "10.42.16.24", exposure: [{ level: "exposed", via: "portal.aster.example" }], observedAt: daysAgo(80) },
        { type: "ip", value: "10.42.16.25", exposure: [{ level: "internal" }], observedAt: daysAgo(80) },
      ]);
      await takeIn(db, { source: await byHand(db), customerId: aster, assets: [{ type: "ip", value: "10.42.16.25", exposure: [{ level: "restricted" }] }], byId: null, held: true, observedAt: new Date(Date.now() - 200 * DAY) });
      expect((await tidyInventory(db)).exposures).toBe(0);
      await savePolicy(db, { customerId: aster, set: { exposure: { staleDays: 30, publicIsExposed: true } } });
      expect((await tidyInventory(db)).exposures).toBe(1);
      const a = await asset("10.42.16.24");
      expect(a.exposure).toBe("unknown");
      expect((await history(a.id))[0]).toMatchObject({ kind: "exposure", what: "stale", before: { level: "exposed", via: "portal.aster.example" }, after: { level: "unknown", days: 30 } });
      expect((await asset("10.42.16.25")).exposure).toBe("restricted");
    });

    it("follows whether an open port on the internet counts as exposed, also for the names that lead there", async () => {
      await give([{ type: "domain", value: "portal.aster.example", dns: [{ type: "A", value: "203.0.113.10" }] }, { type: "ip", value: "203.0.113.10", services: [{ port: 443 }] }]);
      await give([{ type: "domain", value: "portal.aster.example", dns: [{ type: "A", value: "203.0.113.10" }], observedAt: daysAgo(-0.01) }]);
      expect([(await asset("203.0.113.10")).exposure, (await asset("portal.aster.example")).exposure]).toEqual(["exposed", "exposed"]);
      await savePolicy(db, { customerId: null, set: { exposure: { staleDays: 90, publicIsExposed: false } } });
      await tidyInventory(db);
      expect([(await asset("203.0.113.10")).exposure, (await asset("portal.aster.example")).exposure]).toEqual(["unknown", "unknown"]);
      await savePolicy(db, { customerId: null, set: { exposure: { staleDays: 90, publicIsExposed: true } } });
      await tidyInventory(db);
      expect([(await asset("203.0.113.10")).exposure, (await asset("portal.aster.example")).exposure]).toEqual(["exposed", "exposed"]);
    });

    it("passes the tags of a network on, or takes them back", async () => {
      await give([{ type: "network", value: "10.42.16.0/24", tags: ["Production"] }, { type: "ip", value: "10.42.16.24" }]);
      expect((await asset("10.42.16.24")).inheritedTags).toEqual(["Production"]);
      await savePolicy(db, { customerId: aster, set: { tags: { inherit: false, suggested: [] } } });
      await tidyInventory(db);
      expect((await asset("10.42.16.24")).inheritedTags).toEqual([]);
      await savePolicy(db, { customerId: aster, set: {}, reset: ["tags"] });
      await tidyInventory(db);
      expect((await asset("10.42.16.24")).inheritedTags).toEqual(["Production"]);
      // One in the archive doesn't count.
      await setState(db, [await asset("10.42.16.0/24")], "archived", { byId: null, sourceId: scan.id });
      expect((await asset("10.42.16.24")).inheritedTags).toEqual([]);
    });

    it("drops what a source sent after its time, unless the source goes on sending it", async () => {
      const report = (data: object) => ({ type: "ip" as const, value: "10.42.16.24", services: [{ port: 22 }], record: { format: "test/1", data } });
      await give([report({ n: 1 })]);
      await give([{ ...report({ n: 2 }), services: [{ port: 23 }] }]);
      await db.InventoryRecord.where((r) => r.sourceId.eq(scan.id)).updateAndCount({ receivedAt: new Date(Date.now() - 400 * DAY) });
      await db.InventoryObservation.where({ serviceId: there(await db.InventoryService.where({ port: 22 }).first()).id }).updateAndCount({ lastAt: new Date(Date.now() - 400 * DAY) });
      expect((await policyImpact(db, { customerId: null, set: { records: { keep: true, maxKb: 256, months: 6 } } })).records).toBe(1);
      expect((await tidyInventory(db)).records).toBe(1);
      expect((await db.InventoryRecord.all()).map((r) => JSON.parse(r.body))).toEqual([{ n: 2 }]);
    });

    it("runs once a day, and right after the settings were changed", async () => {
      expect(await queueInventoryTidy(db)).toBe(0);
      await give([{ type: "ip", value: "10.42.16.24" }]);
      expect(await queueInventoryTidy(db)).toBe(1);
      expect(await queueInventoryTidy(db)).toBe(0);
      await db.Job.where({ id: "inventory-tidy" }).updateAndCount({ status: "done", finishedAt: new Date(Date.now() - 2 * DAY) });
      expect(await queueInventoryTidy(db)).toBe(1);
      await savePolicy(db, { customerId: null, set: { history: { keep: "all", changes: 100, months: 12 } } });
      await savePolicy(db, { customerId: null, set: { history: { keep: "all", changes: 100, months: 12 } } });
      expect(await count(db.Job.where({ type: "inventory-tidy" }))).toBe(2);
    });

    it("works out again which source counts when a field gets another one", async () => {
      const cmdb = await source("plugin:cmdb", "plugin");
      await takeIn(db, { source: cmdb, customerId: aster, assets: [{ type: "ip", value: "10.42.16.24", environment: "Production", observedAt: daysAgo(9) }] });
      await give([{ type: "ip", value: "10.42.16.24", environment: "Test", observedAt: daysAgo(1) }]);
      expect((await asset("10.42.16.24")).environment).toBe("Test");
      await db.InventorySource.where({ id: cmdb.id }).updateAndCount({ rules: json({ ...trusted, leads: ["environment"] }) });
      await tidyInventory(db, { leads: { sourceId: cmdb.id, fields: ["environment"] } });
      const a = await asset("10.42.16.24");
      expect(a.environment).toBe("Production");
      expect((await history(a.id))[0]).toMatchObject({ what: "environment", before: "Test", after: "Production", sourceId: cmdb.id });
    });
  });

  describe("the fields", () => {
    it("turn into another kind only when every value can", async () => {
      const row = await make({ key: "rack", label: "Rack", type: "text" });
      await give([{ type: "ip", value: "10.42.16.24", fields: { rack: "12" } }, { type: "ip", value: "10.42.16.25", fields: { rack: "Basement" } }, { type: "ip", value: "10.42.16.26" }]);
      const number = input({ key: "rack", label: "Rack", type: "number" });
      expect(await fieldImpact(db, await field("rack"), number)).toEqual({ used: 2, converts: true, misfits: 1, examples: ["Basement"], hidden: 0 });
      await expect(changeField(db, row.id, number)).rejects.toThrow("1 asset has a value that can't become the new type.");
      expect((await field("rack")).type).toBe("text");

      await give([{ type: "ip", value: "10.42.16.25", fields: { rack: "14" }, observedAt: daysAgo(-0.01) }]);
      const before = await history((await asset("10.42.16.24")).id);
      await changeField(db, row.id, number);
      expect((await asset("10.42.16.24")).fields).toEqual({ rack: 12 });
      expect((await db.InventoryFact.where({ field: "rack" }).all()).map((f) => f.value).sort()).toEqual([12, 14]);
      // Nothing about the asset changed, so its history has nothing new.
      expect(await history((await asset("10.42.16.24")).id)).toHaveLength(before.length);
    });

    it("say what a change means for what is there, and keep it", async () => {
      const row = await make({ key: "zone", label: "Zone", type: "select", options: ["Red", "Green"] });
      await give([{ type: "ip", value: "10.42.16.24", fields: { zone: "Red" } }, { type: "network", value: "10.42.16.0/24", fields: { zone: "green" } }]);
      const next = input({ key: "zone", label: "Security zone", type: "select", options: ["Green", "Blue"], appliesTo: ["ip"] });
      expect(await fieldImpact(db, await field("zone"), next)).toEqual({ used: 2, converts: false, misfits: 1, examples: ["Red"], hidden: 1 });
      await changeField(db, row.id, next);
      expect(await field("zone")).toMatchObject({ label: "Security zone", key: "zone", options: ["Green", "Blue"] });
      expect((await asset("10.42.16.24")).fields).toEqual({ zone: "Red" });
      expect((await asset("10.42.16.0/24")).fields).toEqual({ zone: "Green" });
    });

    it("take several values, and one again when nobody has more", async () => {
      const row = await make({ key: "contact", label: "Technical contact", type: "person" });
      await give([{ type: "ip", value: "10.42.16.24", fields: { contact: { person: "Kari Nordmann" } } }]);
      await changeField(db, row.id, input({ key: "contact", label: "Technical contact", type: "person", multiple: true }));
      await give([{ type: "ip", value: "10.42.16.24", fields: { contact: [{ person: "Kari Nordmann" }, { person: "Ola Nordmann" }] }, observedAt: daysAgo(-0.01) }]);
      await expect(changeField(db, row.id, input({ key: "contact", label: "Technical contact", type: "person" }))).rejects.toThrow("can't become");
      await expect(changeField(db, row.id, input({ key: "contact", label: "Technical contact", type: "text", multiple: true }))).rejects.toThrow("can't become");
      const names = await db.InventoryContact.where({ field: "contact" }).orderBy((c) => c.order.asc()).all();
      expect(names.map((c) => c.name)).toEqual(["Kari Nordmann", "Ola Nordmann"]);
    });

    it("keep their values in the archive, where nothing new comes in", async () => {
      const row = await make({ key: "contact", label: "Technical contact", type: "person" });
      await give([{ type: "ip", value: "10.42.16.24", fields: { contact: { person: "Kari Nordmann" } } }]);
      await db.FieldDefinition.where({ id: row.id }).updateAndCount({ archivedAt: new Date() });
      const again = await give([{ type: "ip", value: "10.42.16.24", hostname: "portal-01", fields: { contact: { person: "Ola Nordmann" } }, observedAt: daysAgo(-0.01) }]);
      expect(again.results[0]!.why).toEqual(["There is no field called contact here"]);
      const a = await asset("10.42.16.24");
      // It is still a person, not a value that lies among the others.
      expect(a.fields).toEqual({});
      expect((await db.InventoryContact.where({ assetId: a.id }).all()).map((c) => c.name)).toEqual(["Kari Nordmann"]);
      await db.FieldDefinition.where({ id: row.id }).updateAndCount({ archivedAt: null });
      await give([{ type: "ip", value: "10.42.16.24", fields: { contact: { person: "Ola Nordmann" } }, observedAt: daysAgo(-0.02) }]);
      expect((await db.InventoryContact.where({ assetId: a.id }).all()).map((c) => c.name)).toEqual(["Ola Nordmann"]);
    });

    it("go for good only when nothing is in them, and from the settings that name them", async () => {
      const row = await make({ key: "production", label: "In production", type: "boolean" });
      await give([{ type: "ip", value: "10.42.16.24", fields: { production: true } }]);
      expect(await fieldUse(db, ["production", "cmdb_link"])).toEqual(new Map([["production", 1]]));
      await expect(deleteField(db, row.id)).rejects.toThrow("1 asset has a value in this field. Archive it instead.");
      // Somebody said that there is nothing: that isn't a value.
      await db.run(sql`UPDATE "InventoryFact" SET value = 'null' WHERE field = 'production'`);
      const ip = (await part(null, "types.ip")) as { columns: string[] };
      await savePolicy(db, { customerId: null, set: { "types.ip": { ...ip, columns: ["owner", "field:production"], details: ["production", "hostname"] }, tags: { inherit: true, suggested: ["production"] } } });
      await db.InventorySource.where({ id: scan.id }).updateAndCount({ rules: json({ ...trusted, leads: ["production"], fields: { production: "never", os: "auto" } }), mapping: json({ fields: [{ from: "prod", to: "production" }, { from: "name", to: "os" }] }) });
      await deleteField(db, row.id);
      expect(await part(null, "types.ip")).toMatchObject({ columns: ["owner"], details: ["hostname"] });
      // A tag that happens to be called the same is something else.
      expect(await part(null, "tags")).toMatchObject({ suggested: ["production"] });
      const s = there(await db.InventorySource.first({ id: scan.id }));
      expect(s.rules).toMatchObject({ leads: [], fields: { os: "auto" }, customers: ["*"] });
      expect(s.mapping).toEqual({ fields: [{ from: "name", to: "os" }] });
      await expect(deleteField(db, (await field("asset_owner")).id)).rejects.toThrow("comes with Flawtrail");
      await expect(changeField(db, (await field("environment")).id, input({ key: "environment", label: "Environment", type: "text" }))).rejects.toThrow("its type stays the same");
    });

    it("are read before they are kept: the key, the choices and the default", () => {
      const error = (f: object) => { const r = readFieldInput({ key: "rack", label: "Rack", ...f }); return "error" in r ? r.error : null; };
      expect(error({})).toBeNull();
      expect(error({ key: "Rack 1" })).toContain("Lowercase letters");
      expect(error({ key: "hostname" })).toContain("Every asset has");
      expect(error({ label: "  " })).toBe("Give the field a name");
      expect(error({ type: "select" })).toBe("Add at least one choice");
      expect(error({ type: "select", options: ["A", "a"] })).toBe("Two choices are the same");
      expect(error({ type: "number", preset: "many" })).toBe("The default: Rack must be a number");
      expect(readFieldInput({ key: "rack", label: "Rack", type: "select", options: ["One", "Two"], preset: "two" })).toMatchObject({ field: { preset: "Two" } });
      expect(readFieldInput({ key: "contact", label: "Contact", type: "person", preset: [{ user: "x" }] })).toMatchObject({ field: { preset: undefined } });
    });

    it("stand in the order somebody gave them", async () => {
      const all = async () => (await db.FieldDefinition.where({ entity: "asset" }).orderBy((f) => f.order.asc()).all()).map((f) => f.key);
      const link = await field("cmdb_link");
      await orderFields(db, [link.id, "nobody", link.id]);
      expect((await all()).slice(0, 3)).toEqual(["cmdb_link", "asset_owner", "support_team"]);
    });
  });

  describe("a source's own fields", () => {
    it("go where an administrator put them, also from inside its record", async () => {
      await make({ key: "rack", label: "Rack", type: "text" });
      await db.InventorySource.where({ id: scan.id }).updateAndCount({ mapping: json({ fields: [{ from: "u_env", to: "environment", values: { P: "Production" } }, { from: "location.rack", to: "rack" }, { from: "auth.token", to: "os" }] }) });
      scan = await source("import:nmap");
      const report: AssetReport[] = [{ type: "ip", value: "10.42.16.24", fields: { u_env: "P" }, record: { format: "test/1", data: { location: { rack: "B12" }, auth: { token: "do-not-keep-this-one" } } } }];
      const tried = await give(report, { preview: true, explain: true });
      expect(await count(db.InventoryAsset.where({ customerId: aster }))).toBe(0);
      expect(tried.would).toMatchObject([{ asset: { id: null, type: "ip", key: "10.42.16.24" }, values: expect.arrayContaining([{ field: "environment", says: "Production", before: null, after: "Production" }]) }]);
      await give(report);
      const a = await asset("10.42.16.24");
      expect(a).toMatchObject({ environment: "Production", fields: { rack: "B12" } });
      expect(a.os).not.toContain("do-not-keep");
    });
  });

  it("goes with its customer, and lets nobody else in because of that", async () => {
    await give([{ type: "ip", value: "10.42.16.24", services: [{ port: 443, certificate: { sha256: "ab".repeat(32) } }], record: { format: "t", data: { a: 1 } } }, { type: "network", value: "10.42.16.0/24" }]);
    await give([{ type: "ip", value: "10.42.16.24" }], { customerId: orbit });
    await savePolicy(db, { customerId: null, set: { findings: { mode: "auto", customers: [aster] }, engagements: { mode: "review", customers: [aster, orbit] } } });
    const agent = await source("agent:one", "agent", { ...trusted, customers: [aster] });
    await db.transaction(async (tx) => {
      expect(await deleteInventoryOf(tx, aster)).toBe(2);
      await tx.Customer.where({ id: aster }).deleteFirst();
    });
    expect(await count(db.InventoryAsset.where({ customerId: orbit }))).toBe(1);
    for (const n of [count(db.InventoryChange.where({ customerId: aster })), count(db.InventoryCertificate.where({ customerId: aster })), db.InventoryRecord.all().then((r) => r.length)]) expect(await n).toBe(0);
    expect(there(await db.InventorySource.first({ id: agent.id })).rules).toMatchObject({ customers: [] });
    // An empty list means every customer there, so it is off.
    expect(await part(null, "findings")).toMatchObject({ mode: "off", customers: [] });
    expect(await part(null, "engagements")).toMatchObject({ mode: "review", customers: [orbit] });
    expect([...(await allPolicies(db)).keys()]).toEqual([orbit]);
  });

  it("deletes a great many assets a part at a time, and leaves the last part to go with the customer", async () => {
    const left = (customerId: string) => count(db.InventoryAsset.where({ customerId }));
    await give(Array.from({ length: 11 }, (_, i) => ({ type: "ip" as const, value: `10.42.16.${i + 1}`, services: [{ port: 443 }] })));
    await give([{ type: "ip", value: "10.42.16.1" }], { customerId: orbit });
    const all = await left(aster);
    // Few enough: nothing goes before the customer does.
    expect(await thinInventoryOf(db, aster, 10_000, all)).toEqual({ gone: 0, left: all, more: false });
    // No time: it says how many there still are.
    expect(await thinInventoryOf(db, aster, 0, 4)).toEqual({ gone: 0, left: all, more: true });
    const r = await thinInventoryOf(db, aster, 10_000, 4);
    expect(r).toEqual({ gone: all - r.left, left: await left(aster), more: false });
    expect(r.left).toBeLessThanOrEqual(4);
    expect(r.left).toBeGreaterThan(0);
    expect(await db.transaction((tx) => deleteInventoryOf(tx, aster))).toBe(r.left);
    expect([await left(aster), await left(orbit)]).toEqual([0, 1]);
  });
});
