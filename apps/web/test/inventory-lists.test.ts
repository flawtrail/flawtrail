import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "@flawtrail/core";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { asIs, closeDb, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, approve, assetFields, byHand, liveOf, mergeAssets, setState, sourceFor, takeIn, type By, type Delivery } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import { fromFilter, hostedBy, inFilter } from "../app/utils/inventory";
import { testDatabase } from "../../worker/test/database";

// What stands beside the list has as many as the list that it opens, filters find values with a comma in them, one press is
// one line in the history, and an engagement can always answer what the inventory says now. Over the endpoints, against a
// real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_inv_lists_test");
const hasDb = !!process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const SERVER = join(import.meta.dirname, "../server");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(join(SERVER, "utils")))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(SERVER, "utils", f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");

interface Asking { as: string; query?: Record<string, unknown>; body?: unknown; id?: string }
const told = vi.fn();
vi.stubGlobal("requireUser", async (e: Asking) => accountOf(there(await db.User.where({ id: e.as }).with(ACCOUNT).first())));
vi.stubGlobal("readBody", async (e: Asking) => e.body);
vi.stubGlobal("readValid", async (e: Asking, schema: { parse: (v: unknown) => unknown }) => schema.parse(e.body ?? {}));
vi.stubGlobal("queryValid", (e: Asking, schema: { parse: (v: unknown) => unknown }) => schema.parse(e.query ?? {}));
vi.stubGlobal("param", (e: Asking) => e.id);
vi.stubGlobal("recordActivity", async (_: unknown, a: unknown) => told(a));
let language = "en";
vi.stubGlobal("languageOf", async () => language);
/** Asks an endpoint, with whatever it answers. */
const ask = async (path: string, e: Asking): Promise<any> => ((await import(/* @vite-ignore */ join(SERVER, "api", `${path}.ts`))).default as (e: H3Event) => Promise<unknown>)(e as unknown as H3Event);
const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });

describe("several values in one filter", () => {
  it("come back as they were, also with commas and percent signs in them", () => {
    for (const values of [["name:Nordmann, Ola", "one, two"], ["100%"], ["100%25", "%2C", "%,", "%2,"], [",", "%"], ["a,b,c"]]) expect(fromFilter(inFilter(values)), JSON.stringify(values)).toEqual(values);
    expect(inFilter(["Production", "user:abc", "50% off"])).toBe("Production,user:abc,50% off");
    expect(inFilter([])).toBe("");
    expect(fromFilter(undefined)).toEqual([]);
  });
});

describe.skipIf(!hasDb)("the lists of the inventory", () => {
  let aster: string;
  let by: By;
  const give = async (assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap", { ...usualRules("import"), exposure: "auto" }), customerId: aster, assets, ...more });
  const hand = async (assets: AssetReport[]) => takeIn(db, { source: await byHand(db), customerId: aster, assets, byId: "ada", held: true });
  const asset = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key }).first());
  const ip = (value: string, more: Partial<AssetReport> = {}): AssetReport => ({ type: "ip", value, ...more });

  const side = async (as = "ada") => (await ask("inventory/index.get", { as, query: { customer: aster } })).overview;
  const list = async (query: object, as = "ada") => ask("inventory/assets/index.get", { as, query: { customer: aster, kind: "hosts", ...query } }) as Promise<{ total: number; items: { key: string }[] }>;
  const keys = async (query: object, as = "ada") => (await list(query, as)).items.map((a) => a.key).sort();
  /** Every row beside the list says how many it opens. */
  async function agrees(as = "ada") {
    const o = await side(as);
    const rows: [object, number][] = [];
    for (const s of o.spaces) rows.push([{ space: s.id }, s.hosts], ...s.nets.map((n: { net: string; count: number }) => [{ space: s.id, net: n.net }, n.count]));
    for (const n of o.public.nets) rows.push([{ space: o.public.id, net: n.net }, n.count]);
    const of = new Map<string, number>();
    for (const h of o.public.hosted) {
      rows.push([hostedBy(o.public.id, h.provider, h.region), h.count]);
      of.set(h.provider, (of.get(h.provider) ?? 0) + h.count);
    }
    for (const [provider, count] of of) rows.push([hostedBy(o.public.id, provider), count]);
    if (o.public.id) rows.push([{ space: o.public.id }, o.public.count]);
    for (const [query, count] of rows) expect((await list(query, as)).total, `${as}: ${JSON.stringify(query)}`).toBe(count);
    return o;
  }

  beforeEach(async () => {
    told.mockClear();
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[], builtIn = false) => db.Role.create({ id, key: id, name: id, permissions, builtIn });
    await role("admin", ["users.manage", "settings.manage", "engagements.manage", "engagements.view_all", "inventory.view_all", "inventory.edit", "inventory.review", "inventory.manage"], true);
    await role("some", ["inventory.view", "inventory.edit"]);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    for (const [id, roleId] of [["ada", "admin"], ["sam", "some"]] as const) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId });
    by = { byId: "ada", sourceId: (await byHand(db)).id };
  });
  afterAll(() => closeDb());

  // ── Beside the list ──

  it("have as many public addresses as the rows beside them say, by who hosts them and in the customer's own ranges", async () => {
    const hosting = { provider: "aws", region: "eu-north-1" };
    await give([
      { type: "network", value: "198.51.100.0/28" }, { type: "network", value: "198.51.100.0/29" },
      // In the customer's own range, and hosted all the same.
      ip("198.51.100.3", { hosting }), ip("198.51.100.9"),
      ip("203.0.113.1", { hosting }), ip("203.0.113.2", { hosting: { provider: "aws", region: "eu-west-1" } }), ip("203.0.113.3", { hosting: { provider: "aws" } }), ip("203.0.113.4"),
      // Inside, with a provider and without one.
      ip("10.42.16.24", { hosting }), ip("10.42.16.25"), { type: "device", value: "Printer" },
    ]);
    const o = await agrees();
    expect(o.public).toMatchObject({ count: 6, more: 0, nets: [{ net: "198.51.100.0/28", count: 2 }], hosted: [{ provider: "aws", count: 1 }, { provider: "aws", count: 1 }, { provider: "aws", count: 1 }, { provider: "", count: 1 }] });
    expect(await keys(hostedBy(o.public.id, "aws"))).toEqual(["203.0.113.1", "203.0.113.2", "203.0.113.3"]);
    expect(await keys(hostedBy(o.public.id, ""))).toEqual(["203.0.113.4"]);
    // Asked for without a place, it is everything that somebody hosts.
    expect(await keys({ provider: "aws" })).toEqual(["10.42.16.24", "198.51.100.3", "203.0.113.1", "203.0.113.2", "203.0.113.3"]);
    // The heading and the filters above the list count the same ones.
    expect(await ask("inventory/place.get", { as: "ada", query: { customer: aster, ...hostedBy(o.public.id, "aws") } })).toMatchObject({ ips: 3, hosts: 3 });
    const { items } = await ask("inventory/facets.get", { as: "ada", query: { customer: aster, kind: "hosts", ...hostedBy(o.public.id, "aws"), of: "exposure" } });
    expect(items.reduce((n: number, v: { count: number }) => n + v.count, 0)).toBe(3);
  });

  it("lose no address when networks aren't shown, or aren't for whoever looks", async () => {
    const system = await db.System.create({ key: "PORTAL", name: "Customer portal", customerId: aster, owners: (o) => o.create([{ userId: "sam" }]) });
    await give([{ type: "network", value: "198.51.100.0/28" }, ip("198.51.100.3", { hosting: { provider: "aws" }, system: "PORTAL" }), ip("203.0.113.4"), ip("10.42.16.24")]);
    await db.InventoryAsset.where({ key: "198.51.100.3" }).updateAndCount({ systemId: system.id });
    // Sam sees the addresses of one system, and not the network that one of them is in.
    expect((await agrees("sam")).public).toMatchObject({ count: 1, nets: [], hosted: [{ provider: "aws", count: 1 }] });
    expect((await agrees()).public).toMatchObject({ count: 2, nets: [{ count: 1 }], hosted: [{ provider: "", count: 1 }] });
    const network = (await ask("inventory/settings/index.get", { as: "ada" })).policy["types.network"];
    await ask("inventory/settings/index.patch", { as: "ada", body: { customer: null, set: { "types.network": { ...network, shown: false } } } });
    expect((await agrees()).public).toMatchObject({ count: 2, nets: [], hosted: [{ provider: "", count: 1 }, { provider: "aws", count: 1 }] });
  });

  it("count everything in a /16, with the networks that are known there under it", async () => {
    await give([{ type: "network", value: "10.42.16.0/20" }, { type: "network", value: "10.42.17.0/24" }, { type: "network", value: "10.50.1.0/24" }, { type: "network", value: "fd00:1:2:3::/64" }, ip("10.42.16.24"), ip("10.42.17.5"), ip("10.42.99.7"), ip("10.50.1.4"), ip("10.60.1.1"), ip("fd00:1:2:3::5"), ip("fd00:1:2:4::6"), { type: "host", value: "backup-01" }]);
    const [inside] = (await agrees()).spaces;
    // 10.42.16.0/20 stands under the /16 that is there for 10.42.99.7, and not beside it. Nothing is beside 10.50.1.0/24.
    expect(inside.nets.map((n: { net: string; count: number }) => [n.net, n.count])).toEqual([["10.42.0.0/16", 3], ["10.50.1.0/24", 1], ["10.60.0.0/16", 1], ["fd00:1:2::/48", 2]]);
    expect(inside).toMatchObject({ count: 7, hosts: 8, more: 0 });
    const { items } = await ask("inventory/networks.get", { as: "ada", query: { customer: aster, space: inside.id, net: "10.42.0.0/16" } });
    expect(items.map((n: { net: string; count: number }) => [n.net, n.count])).toEqual([["10.42.16.0/20", 2], ["10.42.96.0/20", 1]]);
  });

  it("say how many more providers and domains there are than fit beside them, and count them all", async () => {
    const two = (n: number) => String(n).padStart(3, "0");
    await give([
      ...Array.from({ length: 104 }, (_, i) => ip(`203.0.113.${i + 1}`, { hosting: { provider: `Host ${two(i)}`, region: "north" } })),
      // The one with the most, in three places.
      ...["north", "south", "west"].map((region, i) => ip(`192.0.2.${i + 1}`, { hosting: { provider: "Host 103", region } })),
      ...Array.from({ length: 503 }, (_, i): AssetReport => ({ type: "domain", value: `aster-${two(i)}.example` })),
    ]);
    const o = await agrees();
    expect(o.public.count).toBe(107);
    expect(o.public.hosted.slice(0, 4).map((h: { provider: string; region: string; count: number }) => [h.provider, h.region, h.count])).toEqual([["Host 103", "north", 2], ["Host 103", "south", 1], ["Host 103", "west", 1], ["Host 000", "north", 1]]);
    expect(new Set(o.public.hosted.map((h: { provider: string }) => h.provider)).size + o.public.more).toBe(104);
    expect(o.public.more).toBe(6);
    expect(o).toMatchObject({ moreDomains: 3, counts: { domains: 503 } });
    expect(o.domains).toHaveLength(500);
  });

  // ── Filters ──

  it("find an owner, a tag and an environment with a comma in it", async () => {
    await hand([ip("10.42.16.24", { owner: { person: "Nordmann, Ola" }, tags: ["one, two"] }), ip("10.42.16.25", { owner: { person: "Nordmann" }, tags: ["one", "two"] }), ip("10.42.16.26", { tags: ["100%25"] })]);
    // Commas of a tag that comes over an endpoint are kept.
    expect((await asset("10.42.16.24")).tags).toEqual(["one, two"]);
    expect(await keys({ owner: inFilter(["name:Nordmann, Ola"]) })).toEqual(["10.42.16.24"]);
    expect(await keys({ owner: inFilter(["name:Nordmann, Ola", "name:Nordmann"]) })).toEqual(["10.42.16.24", "10.42.16.25"]);
    expect(await keys({ tag: inFilter(["one, two"]) })).toEqual(["10.42.16.24"]);
    expect(await keys({ tag: inFilter(["one", "two"]) })).toEqual(["10.42.16.25"]);
    expect(await keys({ tag: inFilter(["100%25"]) })).toEqual(["10.42.16.26"]);
    // A saved view and "choose all" send the same words.
    await ask("inventory/views/index.post", { as: "ada", body: { customer: aster, name: "Ola's", query: { kind: "hosts", owner: inFilter(["name:Nordmann, Ola"]) } } });
    const view = (await ask("inventory/views/index.get", { as: "ada", query: { customer: aster } })).items.find((v: { name: string }) => v.name === "Ola's");
    expect(view).toMatchObject({ count: 1, query: { owner: "name:Nordmann%2C Ola" } });
    expect(await ask("inventory/state.post", { as: "ada", body: { target: { customer: aster, filters: { kind: "hosts", tag: inFilter(["one, two"]) } }, state: "archived" } })).toMatchObject({ changes: 1 });
    expect(await keys({})).toEqual(["10.42.16.25", "10.42.16.26"]);
  });

  // ── The order ──

  it("can be put in order by every column that has one, with those that have nothing in it last", async () => {
    const [first, second, third, bare] = ["203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4"] as const;
    await give([
      ip(first, { os: "Ubuntu", hosting: { provider: "aws", region: "eu-west-1", asn: 64500, country: "NO" }, services: [{ port: 443 }] }),
      ip(second, { os: "debian", hosting: { provider: "aws", region: "eu-north-1", asn: 64510, country: "DE" }, services: [{ port: 22 }, { port: 80 }, { port: 443 }] }),
      ip(third, { os: "Windows", hosting: { provider: "aws", region: "us-east-1", asn: 64496, country: "ES" }, services: [{ port: 22 }, { port: 3389 }] }),
      ip(bare),
    ]);
    const systems = await Promise.all((["Webshop", "Accounts"] as const).map((name) => db.System.create({ key: name.toUpperCase(), name, customerId: aster, ...(name === "Webshop" && { owners: (o: { create: (x: object[]) => unknown }) => o.create([{ userId: "sam" }]) }) })));
    await db.InventoryAsset.where({ key: first }).updateAndCount({ systemId: systems[0]!.id });
    await db.InventoryAsset.where({ key: second }).updateAndCount({ systemId: systems[1]!.id });
    const picture = async (key: string, day: number, visibility = "internal") => {
      const file = await db.Asset.create({ kind: "inventory", mime: "image/png", size: 1, sha256: "0".repeat(64), path: `inventory/${key}-${day}.png` });
      await db.InventoryImage.create({ assetId: (await asset(key)).id, fileId: file.id, capturedAt: new Date(Date.UTC(2026, 10, day)), visibility });
    };
    await picture(first, 1);
    await picture(first, 9);
    await picture(third, 5, "shared");

    const order = async (sort: string, more: object = {}, as = "ada") => (await list({ sort, ...more }, as)).items.map((a) => a.key);
    // Those with the newest screenshot first, and turned round the oldest.
    expect(await order("screenshot")).toEqual([first, third, second, bare]);
    expect(await order("screenshot", { dir: "asc" })).toEqual([third, first, second, bare]);
    expect(await order("ports")).toEqual([second, third, first, bare]);
    expect(await order("os")).toEqual([second, first, third, bare]);
    expect(await order("asn")).toEqual([third, first, second, bare]);
    expect(await order("region")).toEqual([second, first, third, bare]);
    expect(await order("system")).toEqual([second, first, third, bare]);
    // Germany, Norway, Spain. In Norwegian: Norge, Spania, Tyskland.
    expect(await order("country")).toEqual([second, first, third, bare]);
    language = "nb";
    expect(await order("country")).toEqual([first, third, second, bare]);
    language = "en";
    // Page by page they are the same ones.
    expect([...(await order("ports", { per: 10, page: 1 })), ...(await order("ports", { per: 10, page: 2 }))]).toEqual([second, third, first, bare]);

    // Somebody outside the team knows of the shared one only, and the order doesn't say that there is another.
    await db.User.create({ id: "contact", email: "contact@aster.example", name: "contact", roleId: "admin", customerId: aster });
    expect(await order("screenshot", {}, "contact")).toEqual([third, first, second, bare]);
    // Sam owns one of the systems, and sees the assets of it.
    expect(await order("system", {}, "sam")).toEqual([first]);
  });

  // ── The history ──

  it("get one line in the history for one new exposure, and nothing at all when it can't be saved", async () => {
    await hand([ip("10.42.16.24", { exposure: [{ level: "restricted", via: "gateway.aster.example", how: "gateway" }], os: "Linux" })]);
    await give([ip("10.42.16.24", { os: "Ubuntu" })]);
    const before = await asset("10.42.16.24");
    const save = (body: object, revision: number) => ask("inventory/assets/[id]/index.patch", { as: "ada", id: before.id, body: { revision, ...body } });
    const lines = async () => (await db.InventoryChange.where({ assetId: before.id, kind: "exposure" }).orderBy((c) => c.at.asc()).all()).map((c) => [(c.before as { level: string }).level, (c.after as { level: string }).level]);
    const had = await lines();
    await save({ set: { exposure: [{ level: "exposed" }] } }, before.revision);
    expect((await lines()).slice(had.length)).toEqual([["restricted", "exposed"]]);
    const after = await asset("10.42.16.24");
    expect(after).toMatchObject({ exposure: "exposed", exposedVia: "", revision: before.revision + 1 });
    // The same again changes nothing.
    await save({ set: { exposure: [{ level: "exposed" }] } }, after.revision);
    expect(await lines()).toHaveLength(had.length + 1);

    // What can't be saved lets go of nothing either.
    const { revision } = await asset("10.42.16.24");
    const change = { set: { exposure: [{ level: "internal" }] }, release: ["os"] };
    await db.InventorySource.where({ key: "manual" }).updateAndCount({ state: "off" });
    await expect(save(change, revision)).rejects.toThrow("is off");
    await db.InventorySource.where({ key: "manual" }).updateAndCount({ state: "active" });
    await expect(save(change, revision - 1)).rejects.toMatchObject(refused(409));
    expect(await asset("10.42.16.24")).toMatchObject({ exposure: "exposed", os: "Linux", revision });
    await save(change, revision);
    expect(await asset("10.42.16.24")).toMatchObject({ exposure: "internal", os: "Ubuntu" });
  });

  it("show what happened to an asset that became part of another, on its page and in the list of changes", async () => {
    await give([ip("10.42.16.24", { os: "Linux" }), ip("10.42.16.25", { os: "Linux" }), ip("10.42.16.26", { os: "Linux" })], { observedAt: new Date(Date.now() - 3 * 86_400_000) });
    await give([ip("10.42.16.25", { os: "Ubuntu" }), ip("10.42.16.26", { os: "Debian" })]);
    const [kept, gone, first] = await Promise.all(["10.42.16.24", "10.42.16.25", "10.42.16.26"].map(asset));
    await mergeAssets(db, gone!.id, first!.id, by);
    await mergeAssets(db, kept!.id, gone!.id, by);
    const os = (items: { what: string; after: unknown; then: string }[]) => items.filter((c) => c.what === "os" && c.after !== "Linux").map((c) => [c.after, c.then]).sort();
    const theirs = [["Debian", "10.42.16.26"], ["Ubuntu", "10.42.16.25"]];
    expect(os((await ask("inventory/assets/[id]/history.get", { as: "ada", id: kept!.id, query: {} })).items)).toEqual(theirs);
    const { items } = await ask("inventory/changes.get", { as: "ada", query: { customer: aster } });
    expect(os(items)).toEqual(theirs);
    for (const c of items) expect(c.asset).toMatchObject({ id: kept!.id, key: "10.42.16.24" });
    // Only what is in this part of the inventory, by where the asset is now.
    expect((await ask("inventory/changes.get", { as: "ada", query: { customer: aster, net: "10.42.16.25/32" } })).items).toEqual([]);
  });

  // ── What an engagement answers ──

  describe("in an engagement", () => {
    let id: string;
    const TARGET = "host 10.42.16.24";
    const taken = async (key: string, fields: string[], target = TARGET) => {
      const a = await asset(key);
      const live = (await liveOf(db, [a], new Map((await assetFields(db)).map((f) => [f.key, f])))).get(a.id)!.filter((l) => fields.includes(l.field));
      expect(live).toHaveLength(fields.length);
      await approve(db, { engagementId: id, target, asset: a, live, byId: "ada" });
    };
    const now = async () => {
      const { targets, news } = await ask("engagements/[id]/inventory/index.get", { as: "ada", id });
      return { news, fields: targets.flatMap((t: { target: string; fields: object[] }) => t.fields.map((f) => ({ target: t.target, ...f }))) as { target: string; field: string; text: string; taken: { assetId: string }; news: { stamp: string; text: string } | null }[] };
    };
    const use = (body: object) => ask("engagements/[id]/inventory/index.post", { as: "ada", id, body });
    const keep = async (field: string, stamp: string) => ask("engagements/[id]/inventory/index.patch", { as: "ada", id, body: { do: "decline", target: TARGET, fields: [{ field, stamp }] } });
    const fieldOf = async (field: string) => there((await now()).fields.find((f) => f.field === field));

    beforeEach(async () => {
      id = (await db.Engagement.create({ code: "PT-26-001", title: "Customer portal", type: "web_app", status: "active", customerId: aster, createdById: "ada", members: (m) => m.create([{ userId: "ada", role: "lead" }]) })).id;
      await db.ScopeItem.create({ engagementId: id, order: 0, kind: "host", value: "10.42.16.24", inScope: true });
      await hand([ip("10.42.16.24", { hostname: "portal-01", environment: "Test", os: "Linux" })]);
    });

    it("news about an asset in the archive can be used and declined", async () => {
      await taken("10.42.16.24", ["environment", "os"]);
      await hand([ip("10.42.16.24", { environment: "Production", os: "Ubuntu" })]);
      await db.transaction(async (tx) => setState(tx, [await asset("10.42.16.24")], "archived", by));
      expect((await now()).news).toBe(2);
      const environment = await fieldOf("environment");
      await use({ targets: [{ target: TARGET, assetId: environment.taken.assetId, fields: [{ field: "environment", stamp: environment.news!.stamp }] }] });
      expect(await fieldOf("environment")).toMatchObject({ text: "Production", news: null });
      await keep("os", (await fieldOf("os")).news!.stamp);
      expect(await fieldOf("os")).toMatchObject({ text: "Linux", news: null });
      expect((await now()).news).toBe(0);
    });

    it("so can news about one whose name another asset has now, and about one that was merged", async () => {
      await db.ScopeItem.where({ engagementId: id }).updateAndCount({ value: "portal-01" });
      const target = "host portal-01";
      await taken("10.42.16.24", ["environment", "os"], target);
      // The name is at two others now, and what was taken over is part of one of them.
      await hand([ip("10.42.16.24", { hostname: "old-01", environment: "Production" }), ip("10.42.16.30", { hostname: "portal-01", environment: "Production", os: "Ubuntu" }), ip("10.42.16.31", { hostname: "portal-01" })]);
      const old = (await asset("10.42.16.24")).id;
      const f = await fieldOf("environment");
      expect(f).toMatchObject({ news: { text: "Production" }, taken: { assetId: old } });
      await use({ targets: [{ target, assetId: old, fields: [{ field: "environment", stamp: f.news!.stamp }] }] });
      expect(await fieldOf("environment")).toMatchObject({ text: "Production", news: null });
      await mergeAssets(db, (await asset("10.42.16.30")).id, old, by);
      const os = await fieldOf("os");
      expect(os).toMatchObject({ news: { text: "Ubuntu" }, taken: { assetId: (await asset("10.42.16.30")).id } });
      await ask("engagements/[id]/inventory/index.patch", { as: "ada", id, body: { do: "decline", target, fields: [{ field: "os", stamp: os.news!.stamp }] } });
      expect((await now()).news).toBe(0);
      // Another asset that nothing was taken from is still no answer.
      await expect(use({ targets: [{ target: TARGET, assetId: old, fields: [{ field: "os", stamp: "x" }] }] })).rejects.toMatchObject(refused(409));
    });

    it("one target can take news from two assets at once, and that is one target", async () => {
      await taken("10.42.16.24", ["environment"]);
      await hand([ip("10.42.16.30", { os: "Linux" })]);
      await taken("10.42.16.30", ["os"]);
      await hand([ip("10.42.16.24", { environment: "Production" }), ip("10.42.16.30", { os: "Ubuntu" })]);
      const [environment, os] = [await fieldOf("environment"), await fieldOf("os")];
      const one = (f: typeof os) => ({ target: TARGET, assetId: f.taken.assetId, fields: [{ field: f.field, stamp: f.news!.stamp }] });
      expect(await use({ targets: [one(environment), one(os)] })).toEqual({ targets: 1 });
      expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ action: "used_inventory", metadata: expect.objectContaining({ targets: ["10.42.16.24"], count: 1, fields: ["environment", "os"], again: true }) }));
      expect((await now()).news).toBe(0);
    });
  });
});
