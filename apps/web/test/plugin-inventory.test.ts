import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { assetSchema, type AssetReport, type SourceRules } from "@flawtrail/core/inventory";
import { closeDb, encryptSecret, json, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, sourceFor, takeIn, withRules } from "@flawtrail/db/inventory";
import { inventoryLink, manifestSchema, type InventoryAsset, type InventoryReported, type InventoryTarget } from "@flawtrail/plugin-kit";
import { readHost as fromCensys } from "../../../plugins/censys/src/host";
import * as censys from "../../../plugins/censys/test/fixtures";
import { readHost as fromShodan } from "../../../plugins/shodan/src/host";
import * as shodan from "../../../plugins/shodan/test/fixtures";
import { testDatabase } from "../../worker/test/database";

// What a plugin gets of the asset inventory and what it can put there, tried the way a curious one would: the customer it
// wasn't given, the private address, the source that was paused. And the keys it works with but never sees. Against a real
// PostgreSQL in a database of its own; those parts are skipped without DATABASE_URL.

await testDatabase("_plugin_inventory_test");
const hasDb = !!process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, value);
}
const told: { action: string; metadata: Record<string, unknown> }[] = [];
vi.stubGlobal("recordActivity", async (_: unknown, a: (typeof told)[number]) => void told.push(a));

const { answerCall } = await import("../server/utils/plugins/calls");
const { connectInventory, disconnectInventory, inventoryProblem, lookupsFor } = await import("../server/utils/plugins/inventory");
const { ACCOUNT, accountOf } = await import("../server/utils/auth");

// What a plugin sends has to be what the intake reads. This is checked when the types are.
const fits = (a: InventoryAsset): AssetReport => a as AssetReport & typeof a;
void fits;

describe("what Flawtrail's own plugins say about an address", () => {
  const long = "x".repeat(50_000);
  it.each([
    ["Censys", fromCensys(censys.host("203.0.113.14"))],
    ["Censys, when nothing answers", fromCensys(censys.quiet("203.0.113.14"))],
    ["Censys, when everything is too long", fromCensys({ ip: "203.0.113.14", autonomous_system: { name: long }, services: [{ port: 80, protocol: long, banner: long, software: [{ product: long, vendor: long, evidence: [{ data_path: long, found_value: long }] }], endpoints: [{ path: long, http: { html_title: long, status_code: 12_345, uri: long } }] }] })],
    ["Shodan", fromShodan(shodan.host("203.0.113.14"))],
    ["Shodan, when everything is too long", fromShodan({ ip_str: "203.0.113.14", isp: long, data: [{ port: 443, product: long, version: long, data: long, cpe23: [`cpe:2.3:a:${long}`], http: { title: long, status: -1, host: long }, ssl: { jarm: long } }] })],
  ])("is something that the inventory reads: %s", (_, asset) => {
    expect(assetSchema.safeParse(asset).error?.issues ?? []).toEqual([]);
  });
});

const KEY = "sk/live+1234=";
const manifest = manifestSchema.parse({
  api: 1,
  id: "harbour",
  name: "Harbour",
  version: "1.0.0",
  description: "Looks things up.",
  publisher: "Tests",
  license: "MIT",
  source: "https://example.com/plugins/harbour",
  minFlawtrail: "0.2.0",
  permissions: ["read:inventory", "write:inventory"],
  hosts: ["{site}", "elsewhere.example"],
  settings: [
    { key: "site", type: "url", label: "Address" },
    { key: "apiKey", type: "secret", label: "API key", hosts: ["{site}"] },
    { key: "other", type: "secret", label: "Another", hosts: ["elsewhere.example"] },
  ],
  schedules: [{ id: "sync", label: "Sync", every: "15m" }],
});
type Answer<T> = { value: T; error?: undefined } | { value?: undefined; error: { code: string; message: string } };
const scope = (more: object = {}) => ({ plugin: { id: "harbour", accountId: "harbour-account", settings: {}, secrets: { apiKey: encryptSecret(KEY) }, package: { manifest }, ...more }, person: null as unknown, event: null, kind: "schedule", fetches: 0, over: new AbortController().signal });
const ask = async <T>(s: object, method: string, ...args: unknown[]) => JSON.parse(await answerCall(s as never, method, JSON.stringify(args))) as Answer<T>;

describe("a key in the address of a request", () => {
  let server: Server;
  let origin = "";
  const asked: string[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      asked.push(req.url!);
      const url = new URL(req.url!, origin);
      if (url.pathname === "/away") return res.writeHead(302, { location: `https://elsewhere.example${req.url}` }).end();
      res.writeHead(url.pathname === "/wrong" ? 401 : 200, { "x-asked": req.url }).end(`You asked for ${req.url} with ${url.searchParams.get("key")} (${url.searchParams.toString()})`);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    vi.stubEnv("PLUGIN_ALLOWED_HOSTS", new URL(origin).host);
  });
  afterAll(() => new Promise((done) => server.close(done)));
  beforeEach(() => void (asked.length = 0));

  const get = (path: string, auth: object, more: object = {}) => ask<{ status: number; headers: Record<string, string>; text: string }>(scope({ settings: { site: origin }, ...more }), "http.fetch", origin + path, { auth });
  const clean = (answer: unknown) => {
    for (const form of [KEY, encodeURIComponent(KEY), "live", "1234"]) expect(JSON.stringify(answer)).not.toContain(form);
  };

  it("goes out, and doesn't come back to the plugin in any way it is written", async () => {
    const r = await get("/host/198.51.100.7?minify=true", { query: ["key", "apiKey"] });
    expect(asked).toEqual([`/host/198.51.100.7?minify=true&key=${encodeURIComponent(KEY)}`]);
    expect(r.value).toMatchObject({ status: 200, text: expect.stringContaining("with [secret]") });
    clean(r);
    await get("/host/198.51.100.7", { query: ["key", "apiKey"] });
    expect(asked[1]).toBe(`/host/198.51.100.7?key=${encodeURIComponent(KEY)}`);
  });

  it("isn't in what a mistake says, and no redirect takes it anywhere", async () => {
    clean(await get("/wrong", { query: ["key", "apiKey"] }));
    const moved = await get("/away", { query: ["key", "apiKey"] });
    expect(moved.value).toMatchObject({ status: 302, headers: { location: "https://elsewhere.example/away?key=[secret]" } });
    clean(moved);
    expect(asked).toHaveLength(2);
    vi.stubEnv("PLUGIN_ALLOWED_HOSTS", "");
    clean(await get("/host", { query: ["key", "apiKey"] }));
    vi.stubEnv("PLUGIN_ALLOWED_HOSTS", new URL(origin).host);
  });

  it("only goes to the hosts of its setting, once, and under a proper name", async () => {
    expect((await get("/", { query: ["key", "other"] }, { secrets: { other: encryptSecret("x") } })).error).toMatchObject({ code: "forbidden", message: expect.stringContaining("may not be sent to") });
    expect((await get("/?key=mine", { query: ["key", "apiKey"] })).error).toMatchObject({ code: "invalid" });
    expect((await get("/", { query: ["a&b", "apiKey"] })).error).toMatchObject({ code: "invalid" });
    expect((await get("/", { query: ["key", "nothing"] })).error).toBeDefined();
    expect(asked).toEqual([]);
  });

});

describe.skipIf(!hasDb)("a plugin and the asset inventory", () => {
  let aster: string;
  let orbit: string;
  const rules = async (set: Partial<SourceRules>, more: object = {}) => {
    const s = there(await db.InventorySource.where({ key: "plugin:harbour" }).first());
    await db.InventorySource.where({ id: s.id }).updateFirst({ rules: json({ ...withRules(s).may, ...set }), ...more });
  };
  const source = async () => there(await db.InventorySource.where({ key: "plugin:harbour" }).first());
  const targets = async (o: object = {}, s: object = scope()) => {
    const r = await ask<{ items: InventoryTarget[]; next: string | null }>(s, "inventory.targets", o);
    return r.value ? r.value.items.map((t) => t.value).sort() : r.error;
  };
  const report = (r: object, s: object = scope()) => ask<InventoryReported>(s, "inventory.report", { customer: aster, run: "one", assets: [{ type: "ip", value: "198.51.100.9", hosting: { provider: "Harbour Hosting" } }], ...r });
  const asset = async (key: string, customerId: string | null = aster) => there(await db.InventoryAsset.where({ customerId, key }).first());
  const person = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first()));

  beforeEach(async () => {
    told.length = 0;
    await db.run(sql`TRUNCATE "User", "Role", "Customer", "OrgSettings", "InventorySource", "InventorySpace" CASCADE`);
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    const scan = await sourceFor(db, "import", "import:nmap", "Nmap");
    const give = (customerId: string | null, assets: AssetReport[]) => takeIn(db, { source: scan, customerId, assets });
    await give(aster, [
      ...["8.8.4.4", "10.42.16.24", "198.51.100.7", "2001:db8::7"].map((value) => ({ type: "ip" as const, value })),
      ...["aster-shipping.com", "portal.aster-shipping.com", "aster.internal"].map((value) => ({ type: "domain" as const, value })),
      { type: "host", value: "portal-01" },
    ]);
    await give(orbit, [{ type: "ip", value: "1.0.0.1" }]);
    await give(null, [{ type: "ip", value: "9.9.9.9" }]);
    await connectInventory(manifest, true);
    for (const [id, permissions] of [["emil", ["inventory.view_all", "inventory.edit"]], ["rita", ["inventory.view_all"]]] as const) {
      await db.Role.create({ id, key: id, name: id, permissions: [...permissions] });
      await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId: id });
    }
  });
  afterAll(() => closeDb());

  it("keeps observation transitions scoped, idempotent and tied to an existing external mapping", async () => {
    await rules({ customers: [aster], sees: "auto", creates: "auto" });
    const item = { externalId: "vm/1", key: "tcp/8443", kind: "undocumented_port", title: "Undocumented open port",
      port: 8443, transport: "tcp", expected: "Not listed", observed: "Open", status: "open" };
    const send = (patch = {}, customer = aster, more = {}) => ask<{ accepted: number }>({ ...scope(), ...more },
      "inventory.observe", { customer, items: [{ ...item, ...patch }] });
    expect(await send()).toMatchObject({ value: { accepted: 0 } });
    await report({ assets: [{ type: "ip", value: "8.8.4.4", externalId: "vm/1", seen: false }] });
    expect((await send({}, orbit)).error?.code).toBe("forbidden");
    expect((await send({}, aster, { kind: "call" })).error?.code).toBe("forbidden");
    expect((await send({ port: 0 })).error?.code).toBe("invalid");
    expect(await send({ status: "resolved" })).toMatchObject({ value: { accepted: 0 } });
    expect(await send()).toMatchObject({ value: { accepted: 1 } });
    expect(await send()).toMatchObject({ value: { accepted: 1 } });
    const seen = there(await db.InventorySignal.first());
    expect(seen).toMatchObject({ revision: 1, status: "open" });
    const history = () => db.InventorySignalEvent.where({ signalId: seen.id }).orderBy(h => h.revision.asc()).all();
    expect(await history()).toHaveLength(1);
    await send({ status: "resolved", expected: "tcp/8443" });
    await send({ status: "resolved", expected: "tcp/8443" });
    await send();
    expect((await history()).map(h => h.action)).toEqual(["detected", "resolved", "reopened"]);
    const { tidyObservationHistory } = await import("@flawtrail/db/inventory");
    const retention = { keep: "changes", changes: 2, months: 1 } as const;
    expect(await tidyObservationHistory(db, orbit, retention)).toBe(0);
    expect(await tidyObservationHistory(db, aster, retention)).toBe(1);
    expect((await history()).map(h => h.action)).toEqual(["resolved", "reopened"]);
    await rules({ types: ["domain"] });
    expect(await send()).toMatchObject({ value: { accepted: 0 } });
    await rules({ types: [], customers: [orbit] });
    expect((await send()).error?.code).toBe("forbidden");
    expect(await send({}, orbit)).toMatchObject({ value: { accepted: 0 } });
  });

  it("only compares services on this source's own external IDs in an authorized schedule", async () => {
    await rules({ customers: [aster], sees: "auto", creates: "auto" });
    const elevated = scope({ package: { manifest: { ...manifest, permissions: ["write:inventory", "read:inventory-services"] } } });
    const input = { customer: aster, externalIds: ["vm/1", "unmapped"] };
    const compare = (s: object, customer = aster) => ask(s, "inventory.serviceStates", { ...input, customer });
    const assetId = (await asset("8.8.4.4")).id;
    const observed = { assetId, firstSeenAt: new Date(), lastSeenAt: new Date(), transport: "tcp", state: "open", name: "internal" };
    await db.InventoryService.create({ ...observed, port: 8888 });
    await db.InventoryService.create({ ...observed, port: 9999, sourceId: (await source()).id });
    expect((await compare(elevated)).value).toEqual([]);
    const given = await report({ assets: [{ type: "ip", value: "8.8.4.4", externalId: "vm/1", seen: false }] });
    expect(given.error).toBeUndefined();
    expect((await compare(elevated)).value).toEqual([{ externalId: "vm/1", port: 8888, transport: "tcp", state: "open" }]);
    expect((await compare(scope())).error).toBeDefined();
    expect((await compare({ ...elevated, kind: "call" })).error).toBeDefined();
    expect((await compare(elevated, orbit)).error).toBeDefined();
    await rules({ customers: [aster, orbit] });
    expect((await compare(elevated, orbit)).value).toEqual([]);
    await rules({ types: ["domain"] });
    expect((await compare(elevated)).value).toEqual([]);
    await rules({ types: [] }, { state: "paused" });
    expect((await compare(elevated)).error).toBeDefined();
  });

  it("counts only accepted plugin dependencies and returns the same receipt on replay", async () => {
    const from = { type: "domain", value: "portal.aster-shipping.com" } as const;
    const accepted = inventoryLink(from, "runs_on", { type: "host", value: "portal-01" });
    const absent = inventoryLink(from, "uses", { type: "host", value: "missing-host" });
    const assets = [accepted, absent, accepted];
    await rules({ customers: [aster], sees: "review" });
    expect((await report({ assets, run: "pending" })).value?.linked ?? 0).toBe(0);
    await rules({ sees: "auto" });
    expect((await report({ assets })).value).toMatchObject({ linked: 1, again: false });
    expect((await report({ assets })).value).toMatchObject({ linked: 1, again: true });
    await db.InventoryRelation.where({ fromId: (await asset(from.value)).id }).updateAndCount({ held: true, endedAt: new Date() });
    expect((await report({ assets, run: "held" })).value?.linked ?? 0).toBe(0);
  });

  it("pages plugin dependencies without dropping a recent link when IDs sort differently", async () => {
    const { assetGraph } = await import("../server/utils/inventory/graph");
    const root = await asset("portal-01");
    const viewer = await person("rita");
    const ids = (await db.InventoryAsset.where({ customerId: aster }).select("id").all())
      .map(a => a.id).filter(id => id !== root.id).sort().slice(0, 5);
    for (const [i, toId] of ids.entries()) {
      const at = new Date(Date.UTC(2025, 0, i + 1));
      await db.InventoryRelation.create({ fromId: root.id, toId, kind: "uses", firstSeenAt: at, lastSeenAt: at, held: true });
    }
    const page = async (page: number) => (await assetGraph(viewer, root, { view: "all", hops: 1, direction: "both", page }))
      .edges.filter(e => e.kind === "uses").map(e => e.to);
    expect(await page(1)).toEqual(ids.slice(1).map(id => "asset:" + id));
    expect(await page(2)).toEqual(["asset:" + ids[0]]);
  });

  it("reconstructs plugin service history across explicit closure, missing scans and reopening", async () => {
    const { assetGraph } = await import("../server/utils/inventory/graph");
    const root = await asset("8.8.4.4"), viewer = await person("rita");
    const source = await sourceFor(db, "import", "import:nmap", "Nmap");
    const day = (n: number) => "2025-01-0" + n;
    for (const [i, state] of (["open", "closed", "open", "missing", "open"] as const).entries()) {
      await takeIn(db, { source, customerId: aster, observedAt: new Date(day(i + 1)),
        assets: [{ type: "ip", value: root.key, services: state === "missing" ? [] : [{ port: 443, state }],
          ...(state === "missing" && { scanned: { tcp: "443" } }) }] });
    }
    for (const n of [1, 2, 3, 4, 5]) {
      const graph = await assetGraph(viewer, root, { view: "services", hops: 1, direction: "both", page: 1, at: day(n) });
      expect(graph.nodes.some(node => node.kind === "service"), day(n)).toBe(n % 2 === 1);
    }
  });

  it("lets plugins add directed dependencies within their grant and protects maintained links", async () => {
    const web = { type: "domain", value: "portal.aster-shipping.com" } as const;
    const host = { type: "host", value: "portal-01" } as const;
    const assets = [inventoryLink(web, "runs_on", host)];
    const from = await asset(web.value);
    const pair = { fromId: from.id, toId: (await asset(host.value)).id, kind: "runs_on" };
    const link = () => db.InventoryRelation.where(pair).first();
    expect((await report({ assets })).error).toMatchObject({ code: "forbidden" });
    await rules({ customers: [aster], types: ["domain"] });
    await report({ assets, run: "limited" });
    expect(await link()).toBeFalsy();
    await rules({ types: [], sees: "review" });
    await report({ assets, run: "wait" });
    expect(await link()).toBeFalsy();
    await rules({ sees: "auto" });
    expect((await report({ assets, customer: orbit })).error).toMatchObject({ code: "forbidden" });
    expect((await report({ assets })).value).toMatchObject({ again: false, problems: [] });
    const added = there(await link());
    expect(added).toMatchObject({ sourceId: (await source()).id, held: false, endedAt: null });
    expect((await asset(web.value)).lastSeenAt).toEqual(from.lastSeenAt);
    expect((await report({ assets })).value).toMatchObject({ again: true });
    expect(told).toContainEqual(expect.objectContaining({ action: "imported_assets", metadata: expect.objectContaining({ plugin: "harbour" }) }));
    const endedAt = new Date();
    await db.InventoryRelation.where(pair).updateFirst({ held: true, endedAt });
    await report({ assets, run: "again" });
    expect(await link()).toMatchObject({ id: added.id, held: true, endedAt });
    const other = await asset("1.0.0.1", orbit);
    await rules({ customers: [aster, orbit] });
    await report({ assets: [inventoryLink(web, "uses", { type: "ip", value: other.key })], run: "different customer" });
    expect(await db.InventoryRelation.where({ fromId: from.id, toId: other.id }).first()).toBeFalsy();
  });

  it("gets nothing before an administrator gave it somebody", async () => {
    expect(await targets()).toEqual([]);
    expect((await ask(scope(), "inventory.source")).value).toEqual({ state: "active", everyMinutes: 0, customers: [], hidden: 0, fields: [], problem: "" });
    expect((await report({})).error).toMatchObject({ code: "forbidden", message: expect.stringContaining("hasn't given the plugin") });
    expect(await lookupsFor(await asset("8.8.4.4"))).toEqual([]);
  });

  it("hears only what the whole internet can see, of those it was given", async () => {
    await rules({ customers: [aster] });
    // Addresses for examples aren't anywhere on the internet, so nobody is asked about them.
    expect(await targets()).toEqual(["8.8.4.4", "aster-shipping.com"]);
    expect(await targets({ types: ["ip"] })).toEqual(["8.8.4.4"]);
    expect(await targets({ customer: orbit })).toEqual([]);
    expect(await targets({ asset: (await asset("10.42.16.24")).id })).toEqual([]);
    expect(await targets({ asset: (await asset("1.0.0.1", orbit)).id })).toEqual([]);
    expect([await lookupsFor(await asset("8.8.4.4")), await lookupsFor(await asset("10.42.16.24")), await lookupsFor(await asset("portal.aster-shipping.com")), await lookupsFor(await asset("1.0.0.1", orbit))]).toEqual([["harbour"], [], [], []]);
    await rules({ customers: ["own", orbit] });
    expect(await targets()).toEqual(["1.0.0.1", "9.9.9.9"]);
    expect((await ask<{ customers: object[] }>(scope(), "inventory.source")).value!.customers).toMatchObject([{ id: "own" }, { id: orbit, name: "Orbit AS" }]);
    await rules({ customers: ["*"] });
    await db.Customer.where({ id: orbit }).updateFirst({ archived: true });
    expect(await targets()).toEqual(["8.8.4.4", "9.9.9.9", "aster-shipping.com"]);
    await db.InventoryAsset.where({ id: (await asset("8.8.4.4")).id }).updateFirst({ state: "archived" });
    expect(await targets()).toEqual(["9.9.9.9", "aster-shipping.com"]);
    expect(await lookupsFor(await asset("8.8.4.4"))).toEqual([]);
  });

  it("gets all of them a page at a time", async () => {
    await rules({ customers: ["*"] });
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const r: Answer<{ items: InventoryTarget[]; next: string | null }> = await ask(scope(), "inventory.targets", { after, limit: 1 });
      seen.push(...r.value!.items.map((t) => t.value));
      after = r.value!.next;
    } while (after);
    expect(seen.sort()).toEqual(["1.0.0.1", "8.8.4.4", "9.9.9.9", "aster-shipping.com"]);
  });

  it("is the source of what it says, whatever it calls itself", async () => {
    await rules({ customers: [aster], creates: "auto", others: "auto" });
    const r = await report({ assets: [{ type: "ip", value: "8.8.4.4", hosting: { provider: "Harbour Hosting" }, source: "manual", seen: false }, { type: "ip", value: "nonsense" }] });
    expect(r.value).toMatchObject({ again: false, enriched: 1, rejected: 1, problems: [{ what: "nonsense" }] });
    const a = await asset("8.8.4.4");
    expect(a.provider).toBe("Harbour Hosting");
    const from = await db.InventoryFact.where({ assetId: a.id, field: "provider" }).select("sourceId").all();
    expect(from).toEqual([{ sourceId: (await source()).id }]);
    expect(told).toEqual([expect.objectContaining({ action: "imported_assets", actor: "harbour-account", metadata: expect.objectContaining({ name: "Harbour", customer: "Aster AS", plugin: "harbour" }) })]);
    expect((await report({ assets: [{ type: "ip", value: "8.8.4.4", hosting: { provider: "Harbour Hosting" } }] })).value).toMatchObject({ again: true });
    expect(told).toHaveLength(1);
  });

  it("doesn't change when an address was seen last by saying who hosts it", async () => {
    await rules({ customers: [aster], others: "auto" });
    const before = (await asset("8.8.4.4")).lastSeenAt;
    await report({ run: "a", assets: [{ type: "ip", value: "8.8.4.4", hosting: { provider: "Harbour Hosting" }, seen: false }] });
    expect((await asset("8.8.4.4")).lastSeenAt).toEqual(before);
    await report({ run: "b", assets: [{ type: "ip", value: "8.8.4.4", hosting: { provider: "Harbour Hosting" } }] });
    expect((await asset("8.8.4.4")).lastSeenAt!.getTime()).toBeGreaterThan(before!.getTime());
  });

  it("stops at once when it is paused, and hears it", async () => {
    await rules({ customers: [aster] }, { state: "paused" });
    expect(await targets()).toEqual([]);
    expect((await report({})).error).toMatchObject({ code: "forbidden", message: expect.stringContaining("paused") });
    expect((await ask<{ state: string }>(scope(), "inventory.source")).value!.state).toBe("paused");
    expect(await lookupsFor(await asset("8.8.4.4"))).toEqual([]);
  });

  it("never does more than the person who pressed the button", async () => {
    await rules({ customers: ["*"] });
    const by = async (id: string) => ({ ...scope(), kind: "action", person: await person(id) });
    expect((await report({}, await by("rita"))).error).toMatchObject({ code: "forbidden", message: "Only people who can change assets can do this." });
    expect((await report({}, await by("emil"))).value).toMatchObject({ again: false });
    const outsider = { ...(await person("emil")), inventory: undefined, permissions: [] };
    expect(await targets({}, { ...scope(), kind: "action", person: outsider })).toEqual([]);
  });

  it("starts from nobody again when it is installed again, and an update changes nothing", async () => {
    await rules({ customers: [aster], everyMinutes: 60 });
    await connectInventory({ ...manifest, name: "Harbour Pro" }, false);
    expect(await source()).toMatchObject({ name: "Harbour Pro", state: "active", rules: { customers: [aster] } });
    await inventoryProblem(manifest, "The key isn't right.");
    expect((await source()).problem).toBe("The key isn't right.");
    await disconnectInventory("harbour");
    expect(await source()).toMatchObject({ state: "disconnected", problem: "", rules: { customers: [], everyMinutes: 0 } });
    expect(await targets()).toEqual([]);
    await connectInventory(manifest, false);
    expect((await source()).state).toBe("disconnected");
    await connectInventory(manifest, true);
    expect(await source()).toMatchObject({ state: "active", rules: { customers: [] } });
    // Somebody connected it again by hand and gave it everybody, before the plugin was there.
    await rules({ customers: ["*"], everyMinutes: 60 });
    await connectInventory(manifest, true);
    expect(await source()).toMatchObject({ state: "active", rules: { customers: [], everyMinutes: 0 } });
  });

  it("needs both permissions to look things up, and leaves no source without one", async () => {
    const only = (permissions: string[]) => scope({ package: { manifest: { ...manifest, permissions } } });
    expect((await ask(only(["read:inventory"]), "inventory.targets", {})).error?.code).toBe("forbidden");
    expect((await ask(only(["read:findings"]), "inventory.source")).error?.code).toBe("forbidden");
    await connectInventory({ ...manifest, id: "other", permissions: ["read:findings"] }, true);
    expect(await db.InventorySource.where({ key: "plugin:other" }).first()).toBeNull();
  });
});
