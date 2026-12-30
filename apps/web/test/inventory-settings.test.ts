import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "@flawtrail/core";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { closeDb, count, there } from "@flawtrail/db";
import { addInventoryDefaults, sourceFor, takeIn, withRules, type Delivery } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";
import type { Asking } from "./endpoints";

// The settings of the asset inventory over their endpoints: who may change them, that what they leave out is left out
// of lists, filters and numbers too, and that a dry run saves nothing. Against a real PostgreSQL in a database of its
// own; skipped without DATABASE_URL.

await testDatabase("_web_inv_settings_test");
const hasDb = !!process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const { ask: open, emptied, told } = await import("./endpoints");
const ask = (path: string, e: Asking) => open(`inventory/${path}`, e);
const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });

describe.skipIf(!hasDb)("the settings of the inventory", () => {
  let aster: string;
  let orbit: string;
  const give = async (assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap", { ...usualRules("import"), exposure: "auto" }), customerId: aster, assets, ...more });
  const list = (as: string, query: object = {}) => ask("assets/index.get", { as, query: { customer: aster, ...query } }) as Promise<{ total: number; items: { key: string; environment: string; owner: { name: string } | null; fields: object; stale: boolean }[] }>;
  const keys = async (as: string, query: object = {}) => (await list(as, query)).items.map((a) => a.key).sort();
  const set = (body: object) => ask("settings/index.patch", { as: "ada", body: { customer: null, ...body } });
  const change = async (key: string, more: object) => {
    const f = (await ask("settings/fields/index.get", { as: "ada" })).items.find((x: { key: string }) => x.key === key);
    return ask("settings/fields/[id]/index.put", { as: "ada", id: f.id, body: { field: { ...f, ...more } } });
  };
  const filter = (fields: object) => ({ fields: JSON.stringify(fields) });

  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[], builtIn = false) => db.Role.create({ id, key: id, name: id, permissions, builtIn });
    await role("admin", ["users.manage", "settings.manage", "inventory.view_all", "inventory.edit", "inventory.review", "inventory.originals", "inventory.manage"], true);
    await role("keeper", ["inventory.view_all", "inventory.edit", "inventory.manage"]);
    await role("people", ["users.manage", "inventory.view_all", "inventory.manage"]);
    await role("lead", ["engagements.manage", "inventory.view"]);
    await role("reader", ["inventory.view_all"]);
    await role("agent", ["agent.submit"]);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    const user = (id: string, roleId: string, more: object = {}) => db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId, ...more });
    await user("ada", "admin");
    await user("kim", "keeper");
    await user("per", "people");
    await user("rita", "reader");
    await user("contact", "reader", { customerId: aster });
    await user("some", "keeper", { someCustomers: true, worksFor: (w: { create: (x: object[]) => unknown }) => w.create([{ customerId: aster }]) });
  });
  afterAll(() => closeDb());

  it("are for those who may manage the inventory of every customer", async () => {
    for (const as of ["rita", "contact", "some"]) {
      await expect(ask("settings/index.get", { as })).rejects.toMatchObject(refused(403));
      await expect(ask("settings/index.patch", { as, body: { customer: null, set: {} } })).rejects.toMatchObject(refused(403));
      await expect(ask("settings/fields/index.get", { as })).rejects.toMatchObject(refused(403));
      await expect(ask("settings/sources.get", { as })).rejects.toMatchObject(refused(403));
      await expect(ask("settings/access/index.get", { as })).rejects.toMatchObject(refused(403));
    }
    expect(await ask("settings/index.get", { as: "kim" })).toMatchObject({ customer: null, own: [], may: { roles: false } });
  });

  it("say what is a customer's own, count before deleting, and leave a line in the audit log", async () => {
    const history = { keep: "changes", changes: 2, months: 12 };
    for (let i = 0; i < 4; i++) await give([{ type: "ip", value: "10.42.16.24", os: `Linux ${i}` }], { observedAt: new Date(Date.now() - (9 - i) * 60_000) });
    expect((await set({ customer: aster, set: { history }, preview: true })).impact.history).toMatchObject({ changes: 2, assets: 1 });
    expect(told).not.toHaveBeenCalled();
    expect(await set({ customer: aster, set: { history } })).toMatchObject({ changed: ["history"] });
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ action: "updated_inventory_settings", entityId: aster, metadata: { name: "Aster AS", changed: ["history"] } }));
    const of = await ask("settings/index.get", { as: "ada", query: { customer: aster } });
    expect(of).toMatchObject({ own: ["history"], policy: { history }, usual: { history: { changes: 100 } } });
    expect(of.customers).toMatchObject([{ name: "Aster AS", own: ["history"] }, { name: "Orbit AS", own: [] }]);
    // The same again is no change.
    told.mockClear();
    expect((await set({ customer: aster, set: { history } })).changed).toEqual([]);
    expect(told).not.toHaveBeenCalled();
    await expect(set({ set: { history: { ...history, changes: 0 } } })).rejects.toMatchObject(refused(400));
    await expect(set({ customer: "nobody", set: {} })).rejects.toMatchObject(refused(404));
  });

  it("leave a kind of asset out of everything that lists or counts, and lose nothing", async () => {
    await give([{ type: "ip", value: "10.42.16.24" }, { type: "device", value: "Printer" }, { type: "domain", value: "portal.aster.example" }]);
    expect(await keys("rita")).toEqual(["10.42.16.24", "portal.aster.example", "printer"]);
    const off = async (type: string) => ({ ...(await ask("settings/index.get", { as: "ada" })).policy[`types.${type}`], shown: false });
    await set({ set: { "types.device": await off("device"), "types.domain": await off("domain") } });
    expect(await keys("rita")).toEqual(["10.42.16.24"]);
    expect(await keys("rita", { q: "printer" })).toEqual([]);
    expect(await keys("rita", { type: "device" })).toEqual([]);
    expect(await ask("place.get", { as: "rita", query: { customer: aster } })).toMatchObject({ hosts: 1, domains: 0, without: { domains: true, hosts: false } });
    expect((await ask("index.get", { as: "rita", query: { customer: aster } })).overview).toMatchObject({ domains: [], counts: { hosts: 1, domains: 0 } });
    expect((await ask("index.get", { as: "rita" })).customers).toMatchObject([{ name: "", count: 0 }, { name: "Aster AS", count: 1 }, { name: "Orbit AS", count: 0 }]);
    expect((await ask("fields.get", { as: "kim", query: { customer: aster } })).types).toEqual(["ip", "host", "application", "network"]);
    await give([{ type: "device", value: "Printer", os: "PrintOS" }]);
    expect(there(await db.InventoryAsset.where({ key: "printer" }).first())).toMatchObject({ os: "PrintOS", state: "active" });
  });

  it("decide who sees a field, also through a filter, an order or a number", async () => {
    await give([
      { type: "ip", value: "10.42.16.24", environment: "Production", owner: { person: "Kari Nordmann" }, fields: { criticality: "High" } },
      { type: "ip", value: "10.42.16.25", environment: "Test", owner: { person: "Ola Nordmann" }, fields: { criticality: "Low" } },
    ]);
    const all = ["10.42.16.24", "10.42.16.25"];
    for (const q of [{ environment: "Production" }, { owner: "name:Kari Nordmann" }, filter({ criticality: "High" }), filter({ criticality: ["High", "Critical"] })]) {
      expect(await keys("rita", q), JSON.stringify(q)).toEqual(["10.42.16.24"]);
      expect(await keys("contact", q), JSON.stringify(q)).toEqual([]);
    }
    for (const q of [{ environment: "none" }, { owner: "none" }]) expect(await keys("contact", q)).toEqual([]);
    expect(await keys("contact")).toEqual(all);
    for (const a of (await list("contact")).items) expect(a).toMatchObject({ environment: "", owner: null, fields: {} });
    const bySeen = (await list("contact", { dir: "asc" })).items.map((a) => a.key);
    for (const sort of ["owner", "environment"]) expect((await list("contact", { sort, dir: "asc" })).items.map((a) => a.key)).toEqual(bySeen);
    const values = async (as: string, of: string) => (await ask("facets.get", { as, query: { customer: aster, of } })).items.map((v: { value: string; count: number }) => [v.value, v.count]);
    for (const of of ["owner", "environment", "field:criticality", "source"]) expect(await values("contact", of), of).toEqual([]);
    expect(await values("rita", "field:criticality")).toEqual([["High", 1], ["Low", 1]]);
    expect((await ask("views/index.get", { as: "contact", query: { customer: aster } })).items.map((v: { id: string }) => v.id)).toEqual(["exposed", "changed"]);
    const id = there(await db.InventoryAsset.where({ key: "10.42.16.24" }).first()).id;
    const facts = async (as: string) => (await ask("assets/[id]/index.get", { as, id })).asset.facts.map((f: { key: string }) => f.key);
    expect(await facts("contact")).toEqual(["system", "hostname", "provider", "region", "asn", "country", "os"]);
    expect((await facts("rita")).slice(0, 3)).toEqual(["system", "asset_owner", "support_team"]);

    for (const key of ["environment", "asset_owner", "criticality"]) await change(key, { shared: true });
    expect(await keys("contact", { environment: "Production" })).toEqual(["10.42.16.24"]);
    expect(await keys("contact", filter({ criticality: "Low" }))).toEqual(["10.42.16.25"]);
    expect((await list("contact", { sort: "owner" })).items.map((a) => a.owner?.name)).toEqual(["Kari Nordmann", "Ola Nordmann"]);
    expect(await values("contact", "environment")).toEqual([["Production", 1], ["Test", 1]]);
    expect(await values("contact", "field:criticality")).toEqual([["High", 1], ["Low", 1]]);
    expect(await values("contact", "owner")).toEqual([["name:Kari Nordmann", 1], ["name:Ola Nordmann", 1]]);
  });

  it("let somebody rename, share and delete a view of their own, and a shared one only when they set up the inventory", async () => {
    const make = async (as: string, body: object) => (await ask("views/index.post", { as, body: { customer: aster, query: { kind: "hosts", exposure: "exposed" }, ...body } })).id as string;
    const names = async (as: string) => (await ask("views/index.get", { as, query: { customer: aster } })).items.map((v: { name: string }) => v.name).filter(Boolean).sort();
    const rename = (as: string, id: string, body: object) => ask("views/[id].patch", { as, id, body });
    const own = await make("rita", { name: "Exposed" });
    // Nobody else knows of it.
    for (const as of ["kim", "contact"]) await expect(rename(as, own, { name: "Mine", shared: false })).rejects.toMatchObject(refused(404));
    await rename("rita", own, { name: "Exposed hosts", shared: false });
    expect(await names("rita")).toEqual(["Exposed hosts"]);
    expect(told).not.toHaveBeenCalled();
    // Sharing takes the right to edit, as when it is made.
    await expect(rename("rita", own, { name: "Exposed hosts", shared: true })).rejects.toMatchObject(refused(403));

    const ours = await make("some", { name: "On the internet" });
    await rename("some", ours, { name: "On the internet", shared: true });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ action: "shared_inventory_view", metadata: { name: "On the internet" } }));
    expect(await names("rita")).toEqual(["Exposed hosts", "On the internet"]);
    await expect(rename("rita", ours, { name: "Other", shared: true })).rejects.toMatchObject(refused(403));
    await expect(ask("views/[id].delete", { as: "rita", id: ours })).rejects.toMatchObject(refused(403));
    // Whoever sets up the inventory can change what it is called, but not take it for themselves.
    await expect(rename("kim", ours, { name: "Reachable", shared: false })).rejects.toMatchObject(refused(403));
    await rename("kim", ours, { name: "Reachable", shared: true });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ action: "changed_inventory_view", metadata: { name: "Reachable" } }));
    await ask("views/[id].delete", { as: "kim", id: ours });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ action: "deleted_inventory_view", metadata: { name: "Reachable" } }));
    expect(await names("rita")).toEqual(["Exposed hosts"]);
    // Somebody who sees another customer's inventory only doesn't reach it at all.
    const theirs = (await ask("views/index.post", { as: "kim", body: { customer: orbit, name: "Orbit's", query: { kind: "hosts" }, shared: true } })).id;
    await expect(rename("some", theirs, { name: "Mine", shared: true })).rejects.toMatchObject(refused(404));
  });

  it("decide which fields one can filter by, and in which order they stand on the page", async () => {
    await give([{ type: "ip", value: "10.42.16.24", fields: { managed: true, data_classes: ["Internal", "Public"] } }, { type: "ip", value: "10.42.16.25", fields: { managed: false, data_classes: ["Public"] } }]);
    expect(await keys("rita", filter({ data_classes: "Internal" }))).toEqual(["10.42.16.24"]);
    expect(await keys("rita", filter({ data_classes: "Public" }))).toHaveLength(2);
    expect(await keys("rita", filter({ managed: true }))).toEqual([]);
    await change("managed", { filterable: true });
    expect(await keys("rita", filter({ managed: true }))).toEqual(["10.42.16.24"]);
    // An address of a page with something else in it is no error.
    for (const fields of ["{", "[]", '{"managed":{"a":1}}']) expect((await list("rita", { fields })).total).toBe(2);
    // A field that isn't there finds nothing, so a saved view never shows more than it was made for.
    for (const fields of ['{"gone":1}', '{"__proto__":1}', '{"constructor":"x"}']) expect((await list("rita", { fields })).total).toBe(0);
    const { policy } = await ask("settings/index.get", { as: "ada" });
    await set({ set: { "types.ip": { ...policy["types.ip"], details: ["managed", "os"], staleDays: 5 } } });
    await db.InventoryAsset.where({ key: "10.42.16.25" }).updateAndCount({ lastSeenAt: new Date(Date.now() - 6 * 86_400_000) });
    const id = there(await db.InventoryAsset.where({ key: "10.42.16.25" }).first()).id;
    const { asset } = await ask("assets/[id]/index.get", { as: "rita", id });
    expect(asset.facts.slice(0, 3).map((f: { key: string }) => f.key)).toEqual(["managed", "os", "system"]);
    expect(asset.stale).toBe(true);
    expect((await list("rita")).items.map((a) => [a.key, a.stale]).sort()).toEqual([["10.42.16.24", false], ["10.42.16.25", true]]);
  });

  it("ask people for a required field, and never stop a scanner for it", async () => {
    await change("asset_owner", { required: true });
    const add = (asset: object) => ask("assets/index.post", { as: "kim", body: { customer: aster, asset: { type: "ip", value: "10.42.16.30", ...asset } } });
    await expect(add({})).rejects.toMatchObject(refused(400, "Fill in Asset owner"));
    const { id } = await add({ owner: { person: "Kari Nordmann" } });
    const { revision } = there(await db.InventoryAsset.first({ id }));
    await expect(ask("assets/[id]/index.patch", { as: "kim", id, body: { revision, set: { fields: { asset_owner: null } } } })).rejects.toMatchObject(refused(400, "Fill in Asset owner"));
    await ask("assets/[id]/index.patch", { as: "kim", id, body: { revision, set: { os: "Linux" } } });
    expect((await give([{ type: "ip", value: "10.42.16.31" }])).results[0]).toMatchObject({ result: "created", why: ["Asset owner has to be filled in"] });
  });

  it("change fields only as far as their values allow, and never those of findings", async () => {
    const { id } = await ask("settings/fields/index.post", { as: "ada", body: { key: "rack", label: "Rack" } });
    await expect(ask("settings/fields/index.post", { as: "ada", body: { key: "rack", label: "Another" } })).rejects.toMatchObject(refused(409, "the key rack"));
    await expect(ask("settings/fields/index.post", { as: "ada", body: { key: "hostname", label: "Hostname" } })).rejects.toMatchObject(refused(400));
    await give([{ type: "ip", value: "10.42.16.24", fields: { rack: "B12" } }]);
    const put = (field: object, preview = false) => ask("settings/fields/[id]/index.put", { as: "ada", id, body: { field, preview } });
    // Another key is ignored: values, views and rules name the field by it.
    await put({ key: "other", label: "Rack or cabinet" });
    expect((await ask("settings/fields/index.get", { as: "ada" })).items.find((f: { id: string }) => f.id === id)).toMatchObject({ key: "rack", label: "Rack or cabinet", usedIn: 1 });
    expect((await put({ label: "Rack", type: "number" }, true)).impact).toMatchObject({ used: 1, misfits: 1, examples: ["B12"] });
    await expect(put({ label: "Rack", type: "number" })).rejects.toMatchObject(refused(409, "1 asset has a value"));
    await expect(ask("settings/fields/[id]/index.delete", { as: "ada", id })).rejects.toMatchObject(refused(409, "Archive the field instead"));
    await ask("settings/fields/[id]/state.post", { as: "ada", id, body: { archived: true } });
    expect((await list("rita")).items[0]!.fields).toEqual({});
    await ask("settings/fields/[id]/state.post", { as: "ada", id, body: { archived: false } });
    expect((await list("rita")).items[0]!.fields).toEqual({ rack: "B12" });
    const finding = await db.FieldDefinition.create({ entity: "finding", key: "ticket", label: "Ticket", type: "text" });
    await expect(ask("settings/fields/[id]/index.delete", { as: "ada", id: finding.id })).rejects.toMatchObject(refused(409));
    await expect(ask("settings/fields/[id]/index.put", { as: "ada", id: finding.id, body: { field: { label: "x" } } })).rejects.toMatchObject(refused(404));
  });

  it("give the rights of roles as Settings, Roles does", async () => {
    const roles = async (as: string) => new Map<string, any>((await ask("settings/access/index.get", { as })).roles.map((r: { id: string }) => [r.id, r]));
    const seen = await roles("ada");
    expect([...seen.keys()]).not.toContain("agent");
    expect(seen.get("admin")).toMatchObject({ fixed: "admin", people: { here: 1, some: 0, theirs: 0 } });
    expect(seen.get("reader")).toMatchObject({ has: ["inventory.view_all"], people: { here: 1, some: 0, theirs: 1 }, fixed: null });
    expect(seen.get("keeper").people).toEqual({ here: 1, some: 1, theirs: 0 });
    // Somebody who manages people without the settings: nothing they don't have, and no role that has more.
    expect((await roles("per")).get("lead").fixed).toBe("more");
    const put = (as: string, id: string, body: object) => ask("settings/access/[id].put", { as, id, body });
    await expect(put("per", "reader", { add: ["inventory.originals"] })).rejects.toMatchObject(refused(403));
    await expect(put("per", "lead", { remove: ["inventory.view"] })).rejects.toMatchObject(refused(403));
    await expect(put("kim", "reader", { add: ["inventory.edit"] })).rejects.toMatchObject(refused(403));
    await expect(put("ada", "admin", { remove: ["inventory.manage"] })).rejects.toMatchObject(refused(409));
    await expect(put("ada", "agent", { add: ["inventory.view"] })).rejects.toMatchObject(refused(404));
    await expect(put("ada", "reader", { add: ["users.manage"] })).rejects.toThrow();
    await put("ada", "lead", { add: ["inventory.edit"], remove: ["inventory.view"] });
    // Everything else that the role had is still there.
    expect(there(await db.Role.first({ id: "lead" })).permissions).toEqual(["engagements.manage", "inventory.edit"]);
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ action: "updated_role", entityId: "lead", metadata: { name: "lead", added: ["inventory.edit"], removed: ["inventory.view"] } }));
  });

  describe("for a source", () => {
    const plugin = () => sourceFor(db, "plugin", "plugin:cmdb", "CMDB", { customers: [] });
    const RULES = { ...usualRules("plugin"), customers: ["*"], creates: "auto", others: "auto" } as const;

    it("keep what is there of customers and fields, and give each field to one source", async () => {
      const [cmdb, agent] = [await plugin(), await sourceFor(db, "agent", "agent:one", "Recon agent", { leads: ["os", "support_team"] })];
      const { rules, taken } = await ask("sources/[id]/rules.put", { as: "ada", id: cmdb.id, body: { ...RULES, customers: [aster, "gone"], leads: ["support_team", "nonsense"], fields: { criticality: "never", nonsense: "auto" } } });
      expect(rules).toMatchObject({ customers: [aster], leads: ["support_team"], fields: { criticality: "never" } });
      expect(taken).toEqual(["Recon agent"]);
      expect(withRules(there(await db.InventorySource.first({ id: agent.id }))).may.leads).toEqual(["os"]);
      expect(there(await db.Job.where({ type: "inventory-tidy" }).first()).payload).toEqual({ leads: { sourceId: cmdb.id, fields: ["support_team"] } });
      const manual = await sourceFor(db, "manual", "manual", "Entered by hand");
      const finding = await sourceFor(db, "finding", "finding", "Findings");
      for (const id of [manual.id, finding.id]) await expect(ask("sources/[id]/rules.put", { as: "ada", id, body: RULES })).rejects.toMatchObject(refused(409));
      await expect(ask("sources/[id]/rules.put", { as: "rita", id: cmdb.id, body: RULES })).rejects.toMatchObject(refused(403));
    });

    it("can be tried with one record before anything is saved", async () => {
      await give([{ type: "ip", value: "10.42.16.24", environment: "Test" }]);
      const { id } = await plugin();
      const before = await Promise.all([count(db.InventoryAsset), count(db.InventoryFact), count(db.InventoryChange), count(db.InventoryProposal)]);
      const mapping = { fields: [{ from: "u_environment.display_value", to: "environment", values: { Prod: "Production" } }] };
      const record = JSON.stringify({ sys_id: "42", u_environment: { display_value: "Prod" }, password: "a-secret-that-stays-out" });
      const attempt = (more: object) => ask("sources/[id]/try.post", { as: "ada", id, body: { customer: aster, rules: RULES, mapping, record, about: { type: "ip", value: "10.42.16.24" }, ...more } });
      const said = await attempt({});
      expect(said).toMatchObject({ results: [{ what: "10.42.16.24", result: "enriched" }], mapped: [{ from: "u_environment.display_value", to: "environment", value: "Production" }] });
      expect(said.would[0].values).toEqual([{ field: "environment", says: "Production", before: "Test", after: "Production" }]);
      expect(said.paths).toContainEqual({ path: "sys_id", sample: "42" });
      expect(JSON.stringify(said)).not.toContain("a-secret-that-stays-out");
      // What waits is said too, with the rules as they stand in the form.
      expect((await attempt({ rules: { ...RULES, others: "review" } })).would[0]).toMatchObject({ values: [], waits: [{ kind: "value", what: "environment", says: "Production" }] });
      await expect(attempt({ rules: { ...RULES, customers: [orbit] } })).rejects.toMatchObject(refused(400, "isn't allowed"));
      await expect(attempt({ about: undefined })).rejects.toMatchObject(refused(400, "which asset"));
      await expect(attempt({ record: "{" })).rejects.toMatchObject(refused(400, "JSON"));
      await expect(attempt({ record: undefined })).rejects.toMatchObject(refused(404));
      expect(await Promise.all([count(db.InventoryAsset), count(db.InventoryFact), count(db.InventoryChange), count(db.InventoryProposal)])).toEqual(before);
      expect(there(await db.InventorySource.first({ id })).mapping).toEqual({});
    });
  });
});
