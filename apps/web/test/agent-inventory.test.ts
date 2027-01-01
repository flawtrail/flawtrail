import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenRight } from "@flawtrail/core";
import type { SourceRules } from "@flawtrail/core/inventory";
import { closeDb, count, json, sql, there } from "@flawtrail/db";
import { IMPORT_JOB, addInventoryDefaults, runImportJob, withRules, type ImportJob } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import { testDatabase } from "../../worker/test/database";

// What an API key opens in the asset inventory, from the row in the database to the answer, tried the way somebody would who
// wants more of it: the customer next door, what is there already, and what they may not give. Against a real PostgreSQL in
// a database of its own; skipped without DATABASE_URL.

await testDatabase("_agent_inventory_test");
const hasDb = !!process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.stubEnv("NUXT_PUBLIC_ORIGIN", "");
vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { ACCOUNT, accountOf, requireApiToken } = utils as typeof import("../server/utils/auth");
const { checkToken, issueToken, newTokenSchema } = utils as typeof import("../server/utils/agent-tokens");
const { checkOwnKey, newOwnKeySchema, revokeKey } = utils as typeof import("../server/utils/own-keys");
const { callerAgain } = utils as typeof import("../server/utils/connections");
const { agentAssetById, agentInventoryRun, agentListInventories, agentNetworks, agentAssetPictures, agentExportAssets, agentPicturePlace, agentReadAsset, agentSearchAssets, addAssetPicture, inventoriesOpenTo, mayStillAdd, receiveAssets, receiveInventoryFile } = utils as typeof import("../server/utils/agent-inventory");
const { agentAssetQuery, agentAssetsQuery, agentExportQuery, agentFileQuery, agentInventoryReport, agentNetworksQuery, agentPictureAbout, agentScreenshotSchema } = utils as typeof import("../server/utils/agent-inventory-schemas");
const { agentMayUse } = utils as typeof import("../server/utils/agent-rights");
const { MCP_TOOLS } = utils as typeof import("../server/utils/agent-tools");
const { engagementBrief, listEngagementsFor } = utils as typeof import("../server/utils/agent");
const { receiveUpload, uploadPass } = utils as typeof import("../server/utils/agent-uploads");
/** What an administrator lets the agent's source do from now on. */
const letSource = async (rules: Partial<SourceRules>) => {
  const { id, may } = withRules(there(await db.InventorySource.where({ key: "agent:recon" }).first()));
  await db.InventorySource.where({ id }).updateFirst({ rules: json({ ...may, ...rules }) });
};

vi.stubGlobal("getHeader", (e: { headers: Record<string, string> }, name: string) => e.headers[name]);
vi.stubGlobal("throttle", async () => {});
vi.stubGlobal("keptIp", () => "203.0.113.7");
vi.stubGlobal("getUserSession", async () => ({}));
vi.stubGlobal("recordActivity", async () => {});
const event = (secret?: string, body?: Buffer) => ({ headers: secret ? { authorization: `Bearer ${secret}` } : {}, context: {}, body }) as unknown as H3Event;
vi.stubGlobal("readRawBody", async (e: { body: Buffer }) => e.body);
/** The smallest picture there is, and another one. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const OTHER = Buffer.concat([PNG, Buffer.from("x")]);

const BOTH: TokenRight[] = ["inventory", "inventory_read"];
const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });

describe.skipIf(!hasDb)("the asset inventory with an API key", () => {
  let aster: string;
  let orbit: string;
  let shop: string;

  let uploads: string;
  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "agent-inventory-"));
  });
  const person = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first()));
  /** Makes a key for the agent, as the endpoint does. */
  const make = async (rights: TokenRight[], inventoryOf: string[], { by = "aisha", ...more }: { by?: string; engagementIds?: string[] } = {}) => {
    const actor = await person(by);
    const b = newTokenSchema.parse({ name: "Key", rights, all: false, inventoryOf, ...more });
    const owner = there(await db.User.where({ id: "aisha" }).with(ACCOUNT).first());
    const join = await checkToken(actor, b, "recon", owner);
    const { row, secret } = await db.transaction((tx) => issueToken(tx, actor, { id: "recon", name: "Recon" }, b, join));
    return { id: row.id, secret, as: (need: "read" | TokenRight = "read") => requireApiToken(event(secret), need) };
  };
  type Key = Awaited<ReturnType<typeof make>>;
  const send = async (key: Key, assets: unknown[], more: object = {}, preview = false) => receiveAssets(event(), await key.as("inventory"), agentInventoryReport.parse({ assets, ...more }), { preview });
  const search = async (key: Key, q: object = {}) => agentSearchAssets(await key.as("inventory_read"), agentAssetsQuery.parse(q));
  const read = async (key: Key, asset: string, more: object = {}) => agentReadAsset(await key.as("inventory_read"), agentAssetQuery.parse({ asset, ...more }));
  /** Without asking anybody, for these customers. */
  const trust = (customers: string[]) => letSource({ creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto", customers });
  const ip = (value: string, more: object = {}) => ({ type: "ip", value, services: [{ port: 443, name: "https" }], ...more });

  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Finding", "Customer", "OrgSettings", "Counter", "InboxItem", "System", "ActivityEvent", "InventorySource", "InventorySpace", "Job", "Asset" CASCADE`);
    await addInventoryDefaults(db);
    const role = (id: string, permissions: string[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("lead", ["findings.write", "findings.review", "engagements.manage", "engagements.view_all", "imports.run", "agents.manage", "inventory.view_all", "inventory.edit", "inventory.review", "inventory.manage"]);
    await role("editor", ["findings.write", "agents.manage", "inventory.view_all", "inventory.edit"]);
    await role("reader", ["findings.write", "agents.manage", "inventory.view_all"]);
    await role("tester", ["findings.write", "agents.manage"]);
    await role("agent", ["agent.submit", "imports.run"]);
    const user = (id: string, roleId: string, more: object = {}) => db.User.create({ id, email: `${id}@fjord.example`, name: id[0]!.toUpperCase() + id.slice(1), roleId, ...more });
    for (const [id, roleId] of [["aisha", "lead"], ["emil", "editor"], ["rita", "reader"], ["jonas", "tester"]] as const) await user(id, roleId);
    await user("recon", "agent", { kind: "agent", ownerId: "aisha" });
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    shop = (await db.Engagement.create({ code: "PT-26-001", title: "Shop", type: "web_app", status: "active", customerId: aster, createdById: "aisha", members: (e) => e.create([{ userId: "aisha", role: "lead" }, { userId: "recon", role: "agent" }]) })).id;
  });
  afterAll(async () => {
    await closeDb();
    await rm(uploads, { recursive: true, force: true });
  });

  describe("whose it is", () => {
    it("opens nothing for a key without the right, however many engagements that has", async () => {
      const lead = await make(["findings", "log", "imports"], [], { engagementIds: [shop] });
      for (const need of BOTH) await expect(lead.as(need)).rejects.toMatchObject(refused(403));
      const me = await lead.as();
      expect(me.inventory).toBeUndefined();
      expect(await inventoriesOpenTo(me)).toEqual([]);
      expect(MCP_TOOLS.filter((t) => agentMayUse(me, t.name)).map((t) => t.name)).not.toEqual(expect.arrayContaining(["search_assets"]));

      // One from before there was an inventory, and one whose row says a customer but no right.
      await db.ApiToken.where({ id: lead.id }).updateFirst({ everywhere: true, engagementIds: [], inventoryOf: ["*"] });
      const old = await lead.as();
      for (const run of [() => agentSearchAssets(old, agentAssetsQuery.parse({})), () => agentListInventories(old), () => agentReadAsset(old, { asset: "10.42.16.24" }), () => agentNetworks(old, agentNetworksQuery.parse({}))]) await expect(run()).rejects.toMatchObject({ statusCode: 403 });
      expect(await inventoriesOpenTo(old)).toEqual([]);
    });

    it("needs no engagement for the inventory alone, and opens none then", async () => {
      const key = await make(BOTH, [aster]);
      const me = await key.as();
      expect(await listEngagementsFor(me, true)).toEqual([]);
      await expect(engagementBrief(me, shop)).rejects.toMatchObject({ statusCode: 404 });
      expect((await inventoriesOpenTo(me)).map((w) => w.name)).toEqual(["Aster AS"]);
      expect(MCP_TOOLS.filter((t) => agentMayUse(me, t.name)).map((t) => t.name)).toEqual(expect.arrayContaining(["list_inventories", "search_assets", "get_asset", "get_route_history", "get_route_schema_diff", "get_api_schema_diff", "get_api_schema_history", "report_api_schema", "report_assets"]));
    });

    it("has to be said, and is never more than whoever makes the key can open", async () => {
      await expect(make(["inventory_read"], [])).rejects.toMatchObject(refused(400, "Choose whose"));
      await expect(make(["findings"], [aster])).rejects.toMatchObject(refused(400));
      // They read the inventory and can't change it, and the other one has nothing to do with it at all.
      await expect(make(["inventory"], [aster], { by: "rita" })).rejects.toMatchObject(refused(403, "yourself"));
      await make(["inventory_read"], [aster], { by: "rita" });
      await expect(make(["inventory_read"], [aster], { by: "jonas" })).rejects.toMatchObject(refused(403, "yourself"));
      await db.Customer.where({ id: orbit }).updateFirst({ archived: true });
      await expect(make(["inventory_read"], [aster, orbit])).rejects.toMatchObject(refused(409));
      await expect(make(["inventory_read"], ["nobody"])).rejects.toMatchObject(refused(409));
      expect(await count(db.ApiToken)).toBe(1);
    });

    it("stays within the customers that whoever gave it is let in to", async () => {
      await db.User.where({ id: "emil" }).updateFirst({ someCustomers: true, worksFor: (w) => w.create([{ customerId: aster }]) });
      await expect(make(BOTH, [orbit], { by: "emil" })).rejects.toMatchObject(refused(409));
      await expect(make(BOTH, ["own"], { by: "emil" })).rejects.toMatchObject(refused(409));
      const all = await make(BOTH, ["*"], { by: "emil" });
      expect((await inventoriesOpenTo(await all.as())).map((w) => w.key)).toEqual(["ASTER"]);
    });

    it("answers about a customer it doesn't open as about one that isn't there", async () => {
      const key = await make(BOTH, [aster]);
      const answers = await Promise.all(["ORBIT", "Orbit AS", orbit, "own", "nobody"].map((customer) => search(key, { customer }).catch((e: Error & { statusCode: number }) => [e.statusCode, e.message])));
      expect(new Set(answers.map((a) => JSON.stringify(a)))).toHaveLength(1);
      expect(answers[0]).toEqual([404, expect.any(String)]);
      await expect(send(key, [ip("10.42.16.24")], { customer: "ORBIT" })).rejects.toMatchObject({ statusCode: 404, message: (answers[0] as string[])[1] });
      expect(await count(db.InventoryProposal)).toBe(0);
    });

    it("can be left out only when there is one", async () => {
      expect((await search(await make(BOTH, [aster]))).customer.key).toBe("ASTER");
      const two = await make(BOTH, [aster, orbit]);
      await expect(search(two)).rejects.toMatchObject(refused(400, "Aster AS, Orbit AS"));
      expect((await search(two, { customer: "orbit" })).customer.name).toBe("Orbit AS");
    });
  });

  describe("what comes in", () => {
    it("waits for review, goes in at once when it is trusted, and changes nothing the second time", async () => {
      const key = await make(BOTH, [aster]);
      const first = await send(key, [ip("10.42.16.24")]);
      expect(first).toMatchObject({ counts: { created: 0, review: 1 }, assets: [{ value: "10.42.16.24", result: "review", assetId: null }] });
      expect(await count(db.InventoryAsset.where({ type: "ip" }))).toBe(0);
      expect(await db.InventoryProposal.where({ customerId: aster }).select("state").all()).toEqual([{ state: "open" }]);

      await trust([aster]);
      const second = await send(key, [ip("10.42.16.24")]);
      expect(second).toMatchObject({ counts: { created: 1, review: 0 } });
      const third = await send(key, [ip("10.42.16.24")]);
      expect(third).toMatchObject({ counts: { created: 0, enriched: 0, unchanged: 1 } });
      expect(await count(db.InventoryAsset.where({ type: "ip" }))).toBe(1);

      const known = await read(key, "10.42.16.24");
      expect(known).toMatchObject({ value: "10.42.16.24", customer: { key: "ASTER" }, services: [{ port: 443, name: "https", source: "Recon" }] });
      expect((await search(key, { q: "10.42.16.24" })).assets).toMatchObject([{ id: known.id, value: "10.42.16.24" }]);
      // The filters that people write work here too.
      expect((await search(key, { q: "port:443 service:https" })).assets).toMatchObject([{ id: known.id }]);
      expect((await search(key, { q: "-port:443" })).assets.map((a) => a.id)).not.toContain(known.id);
      // And what they found on it, so that nobody has to open each one. Without such a search there is nothing to say.
      expect((await search(key, { q: "port:443" })).assets).toMatchObject([{ matches: [{ port: "443/tcp", service: "https" }] }]);
      expect((await search(key)).assets[0]).not.toHaveProperty("matches");
      expect(await agentAssetById(await key.as(), known.id)).toMatchObject({ id: known.id });
    });

    it("compares versions, and tells those that have one from those where nobody knows", async () => {
      const key = await make(BOTH, [aster]);
      await trust([aster]);
      const nginx = (value: string, version?: string) => ip(value, { services: [{ port: 443, name: "https", product: "nginx", ...(version && { version }) }, { port: 22, name: "ssh", product: "OpenSSH", version: "9.6p1" }] });
      await send(key, [nginx("10.42.16.24", "1.9.2"), nginx("10.42.16.25", "1.25.4"), nginx("10.42.16.26")]);
      const found = async (q: string) => (await search(key, { q })).assets.map((a) => [a.value, a.matches]);
      expect(await found("software:nginx<1.25.4")).toEqual([["10.42.16.24", [{ port: "443/tcp", service: "https", product: "nginx", version: "1.9.2" }]]]);
      expect(await found("software:nginx<1.25.4?")).toEqual([["10.42.16.26", [{ port: "443/tcp", service: "https", product: "nginx", version: "" }]]]);
    });

    it("keeps the same address of two customers apart", async () => {
      const both = await make(BOTH, [aster, orbit]);
      await trust([aster, orbit]);
      await send(both, [ip("10.42.16.24", { hostname: "aster-web" })], { customer: "ASTER" });
      await send(both, [ip("10.42.16.24", { hostname: "orbit-web" })], { customer: "ORBIT" });
      expect(await db.InventoryAsset.where({ key: "10.42.16.24" }).orderBy((a) => a.hostname.asc()).select("customerId", "hostname").all()).toEqual([{ customerId: aster, hostname: "aster-web" }, { customerId: orbit, hostname: "orbit-web" }]);

      const one = await make(["inventory_read"], [aster]);
      expect((await search(one)).assets.map((a) => a.hostname)).toEqual(["aster-web"]);
      const other = await read(both, "10.42.16.24", { customer: "ORBIT" });
      await expect(agentAssetById(await one.as(), other.id)).rejects.toMatchObject({ statusCode: 404 });
      await expect(read(one, other.id)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("says which internal network an address is in, when the same one is in two", async () => {
      const key = await make(BOTH, [aster]);
      await trust([aster]);
      await send(key, [ip("10.42.16.24", { network: "Office" }), ip("10.42.16.24", { network: "Datacentre" }), ip("203.0.113.24")]);
      expect((await search(key, { sort: "address" })).assets.map((a) => [a.value, a.network])).toEqual(expect.arrayContaining([["10.42.16.24", "Office"], ["10.42.16.24", "Datacentre"], ["203.0.113.24", null]]));
      await expect(read(key, "10.42.16.24")).rejects.toMatchObject({ statusCode: 409 });
      expect((await read(key, "10.42.16.24", { network: "Office" })).network).toBe("Office");
    });

    it("is trusted per source, and nobody who can't manage the inventory makes that wider", async () => {
      await make(BOTH, [aster]);
      await trust([aster]);
      await expect(make(BOTH, [aster, orbit], { by: "emil" })).rejects.toMatchObject(refused(403, "trusted"));
      await expect(make(BOTH, ["*"], { by: "emil" })).rejects.toMatchObject(refused(403, "trusted"));
      // Reading more is no matter of trust, and neither is another key for the same.
      await make(["inventory_read"], [orbit], { by: "emil" });
      await make(BOTH, [aster], { by: "emil" });
      await make(BOTH, [orbit]);
      const { may } = withRules(there(await db.InventorySource.where({ key: "agent:recon" }).first()));
      expect([...may.customers].sort()).toEqual([aster, orbit].sort());
    });

    it("gives a file of what it reads, when whoever made the key may export", async () => {
      const key = await make(BOTH, [aster]);
      await trust([aster]);
      await send(key, [ip("10.42.16.24"), ip("10.42.16.25", { services: [] }), ip("2001:db8::24")]);
      const said = vi.fn();
      vi.stubGlobal("recordActivity", async (_: unknown, a: { actor: { id: string } }) => said({ ...a, actor: a.actor.id }));
      vi.stubGlobal("setResponseHeaders", () => {});
      const save = async (q: object, by = key) => {
        const parts: string[] = [];
        const res = new Writable({ write: (part, _, done) => (parts.push(String(part)), done()) });
        await agentExportAssets({ node: { res } } as unknown as H3Event, await by.as("inventory_read"), agentExportQuery.parse(q));
        return parts.join("");
      };
      const mayExport = (permissions: string[]) => db.Role.where({ id: "lead" }).updateFirst({ permissions });
      const { permissions } = there(await db.Role.first({ id: "lead" }));
      await expect(save({ format: "ports" })).rejects.toMatchObject(refused(403, "Aisha"));
      expect(said).not.toHaveBeenCalled();

      await mayExport([...permissions, "inventory.export"]);
      expect(await save({ format: "ports" })).toBe("10.42.16.24:443\n[2001:db8::24]:443\n");
      expect(said).toHaveBeenCalledExactlyOnceWith({ actor: "recon", action: "exported_assets", entityType: "inventory", entityId: null, metadata: { name: "Aster AS", format: "ports", count: 2, leftOut: expect.any(Number), filters: "state: active" } });
      expect(await save({ format: "addresses", port: "443", q: "10.42" })).toBe("10.42.16.24\n");
      await expect(save({ customer: "ORBIT", format: "csv" })).rejects.toMatchObject({ statusCode: 404 });
      await expect(save({ format: "csv" }, await make(["inventory"], [aster]))).rejects.toMatchObject(refused(403));
      vi.stubGlobal("recordActivity", async () => {});
    });

    it("is refused for a customer that an administrator took away, and when the source is paused", async () => {
      const key = await make(BOTH, [aster, orbit]);
      await trust([aster]);
      await expect(send(key, [ip("10.42.16.24")], { customer: "ORBIT" })).rejects.toMatchObject({ statusCode: 409 });
      await db.InventorySource.where({ key: "agent:recon" }).updateFirst({ state: "paused" });
      await expect(send(key, [ip("10.42.16.24")], { customer: "ASTER" })).rejects.toMatchObject(refused(403, "paused"));
      expect(await count(db.InventoryAsset.where({ type: "ip" }))).toBe(0);
    });

    it("is taken in once under the same name, and a preview not at all", async () => {
      const key = await make(BOTH, [aster]);
      await trust([aster]);
      expect(await send(key, [ip("10.42.16.24")], {}, true)).toMatchObject({ preview: true, run: null, counts: { created: 1 } });
      expect(await count(db.InventoryAsset.where({ type: "ip" }))).toBe(0);
      const first = await send(key, [ip("10.42.16.24")], { run: { id: "nightly-1" } });
      expect(first).toMatchObject({ again: false, run: { externalId: "nightly-1", state: "done" } });
      expect(await send(key, [ip("10.42.16.25")], { run: { id: "nightly-1" } })).toMatchObject({ again: true, run: { id: first.run!.id }, audit: null });
      expect(await count(db.InventoryAsset.where({ type: "ip" }))).toBe(1);
      expect(await agentInventoryRun(await key.as(), first.run!.id)).toMatchObject({ state: "done", counts: { created: 1 }, problems: [] });
    });
  });

  describe("a key that only sends in", () => {
    it("hears the same about what is new as about what was there", async () => {
      const full = await make(BOTH, [aster]);
      await trust([aster]);
      await send(full, [ip("10.42.16.24", { hostname: "portal-01" })]);
      const blind = await make(["inventory"], [aster]);
      const asks = async (preview: boolean) => {
        const { run: _r, audit: _a, ...answer } = await send(blind, [ip("10.42.16.24"), ip("10.42.16.99"), ip("10.42.16.300"), { type: "ip", value: "10.42.16.98", retired: true }], {}, preview);
        return answer;
      };
      for (const answer of [await asks(true), await asks(false)]) {
        expect(answer.counts).toEqual({ received: 3, rejected: 1 });
        expect(answer.assets).toEqual([
          { at: 0, value: "10.42.16.24", result: "received", why: [] },
          { at: 1, value: "10.42.16.99", result: "received", why: [] },
          { at: 2, value: "10.42.16.300", result: "rejected", why: [expect.stringContaining("isn't an IP address")] },
          { at: 3, value: "10.42.16.98", result: "received", why: [] },
        ]);
      }
      for (const run of [() => search(blind), () => read(blind, "10.42.16.24")]) await expect(run()).rejects.toMatchObject({ statusCode: 403 });
      const inventories = await agentListInventories(await blind.as());
      expect(inventories).toMatchObject({ canRead: false, canAdd: true, inventories: [{ key: "ASTER" }] });
      expect(JSON.stringify(inventories)).not.toContain("networks");
    });

    it("hears nothing about what waits, is not taken or can't be told apart either", async () => {
      await make(BOTH, [aster]);
      const blind = await make(["inventory"], [aster]);
      const run = async (value: string) => (await send(blind, [ip(value, { system: "No such system" })])).run!.id;
      const waits = await run("10.42.16.24");
      await letSource({ creates: "never" });
      const never = await run("10.42.16.25");
      for (const id of [waits, never]) {
        const r = await agentInventoryRun(await blind.as(), id);
        expect(r).toMatchObject({ state: "done", total: 1, done: 1, counts: null, problems: [] });
      }
    });
  });

  describe("a scanner's file", () => {
    const nmap = (...ips: string[]) =>
      Buffer.from(`<?xml version="1.0"?><nmaprun scanner="nmap" args="nmap -sV -oX - 10.42.16.0/28" start="1796378400"><scaninfo type="syn" protocol="tcp" services="443"/>${ips.map((ip) => `<host endtime="1796378460"><status state="up"/><address addr="${ip}" addrtype="ipv4"/><ports><port protocol="tcp" portid="443"><state state="open"/><service name="https"/></port></ports></host>`).join("")}<runstats><finished time="1796378500" exit="success"/></runstats></nmaprun>`);
    const upload = async (k: Key, file: Buffer, o: object = {}) => receiveInventoryFile(event(undefined, file), await k.as("inventory"), "scan.xml", agentFileQuery.parse(o));
    const things = () => count(db.InventoryAsset.where((a) => a.type.eq("ip")));

    it("has the agent as its source, so new assets wait, and comes in once", async () => {
      const key = await make(BOTH, [aster]);
      const first = await upload(key, nmap("10.42.16.2", "10.42.16.3"));
      expect(first).toMatchObject({ format: "Nmap", again: false, customer: { id: aster }, counts: { created: 0, review: 2 }, audit: { action: "imported_assets" } });
      expect(first.problems).toHaveLength(2);
      expect(await things()).toBe(0);
      expect(await count(db.InventorySource.where({ kind: "import" }))).toBe(0);
      expect(await db.InventoryRun.select("id", "startedById").all()).toEqual([{ id: first.run!.id, startedById: null }]);
      expect(await agentInventoryRun(await key.as("inventory"), first.run!.id)).toMatchObject({ state: "done", counts: { review: 2 } });
      expect(await upload(key, nmap("10.42.16.2", "10.42.16.3"))).toMatchObject({ again: true, audit: null, run: { id: first.run!.id } });
      await trust([aster]);
      expect(await upload(key, nmap("10.42.16.4"), { preview: "1" })).toMatchObject({ preview: true, run: null, audit: null, counts: { created: 1 } });
      expect(await things()).toBe(0);
      expect(await upload(key, nmap("10.42.16.4"))).toMatchObject({ counts: { created: 1 } });
      expect(await things()).toBe(1);
      // What it is can be said, for a file that nothing in it tells.
      expect(await upload(key, Buffer.from("10.42.16.5\n10.42.16.6\n"), { format: "list" })).toMatchObject({ counts: { created: 2 } });
      expect(() => agentFileQuery.parse({ format: "word" })).toThrow();
    });

    it("goes to no other customer, and says nothing to a key that can't read", async () => {
      const key = await make(["inventory"], [aster]);
      await trust([aster, orbit]);
      await expect(upload(key, nmap("10.42.16.2"), { customer: "ORBIT" })).rejects.toMatchObject({ statusCode: 404 });
      const counts = { received: 1, rejected: 0 };
      expect(await upload(key, nmap("10.42.16.2"))).toMatchObject({ counts, problems: [] });
      // Known now, and it hears the same as when it was new.
      expect(await upload(key, nmap("10.42.16.2"), { scanned: "443" })).toMatchObject({ counts, problems: [] });
      await expect(upload(await make(["inventory_read"], [aster]), nmap("10.42.16.2"))).rejects.toMatchObject({ statusCode: 403 });
      await expect(upload(key, Buffer.from("nothing that anybody knows {"))).rejects.toMatchObject({ statusCode: 400 });
      await expect(upload(key, Buffer.alloc(0))).rejects.toMatchObject({ statusCode: 400 });
    });

    it("says no more to a key of somebody who can read there themselves, when the key can't", async () => {
      const me = await person("emil");
      const b = newOwnKeySchema.parse({ name: "Nightly scan", rights: ["inventory"], all: false, inventoryOf: [aster] });
      await checkOwnKey(me, b);
      const { secret } = await db.transaction((tx) => issueToken(tx, me, me, b));
      const own = async () => requireApiToken(event(secret), "inventory");
      for (const ips of [["10.42.16.2"], ["10.42.16.2", "10.42.16.3"]]) {
        const said = await receiveInventoryFile(event(undefined, nmap(...ips)), await own(), "scan.xml", agentFileQuery.parse({}));
        expect(said).toMatchObject({ counts: { received: ips.length, rejected: 0 }, problems: [] });
        expect(JSON.stringify({ ...said, audit: null })).not.toMatch(/created|enriched|unchanged|"review"/);
      }
      const sent = await receiveAssets(event(), await own(), agentInventoryReport.parse({ assets: [ip("10.42.16.2")] }), { preview: false });
      expect(sent).toMatchObject({ counts: { received: 1, rejected: 0 } });
      await expect(agentSearchAssets(await own(), agentAssetsQuery.parse({}))).rejects.toMatchObject({ statusCode: 403 });
    });

    it("waits for the worker when it is large, and is only read if the key still works then", async () => {
      const key = await make(BOTH, [aster]);
      const many = nmap(...Array.from({ length: 2001 }, (_, i) => `10.42.${Math.floor(i / 250)}.${(i % 250) + 1}`));
      await expect(upload(key, many, { preview: "1" })).rejects.toMatchObject({ statusCode: 413 });
      const { run } = await upload(key, many);
      expect(run).toMatchObject({ state: "queued" });
      expect(await upload(key, many)).toMatchObject({ run });
      const job = there(await db.Job.where({ type: IMPORT_JOB }).first());
      const { tokenId } = job.payload as unknown as ImportJob;
      const mayStill = () => mayStillAdd(tokenId!, aster);
      expect(await mayStill()).toBe(true);
      expect(await mayStillAdd(tokenId!, orbit)).toBe(false);
      await db.ApiToken.where({ id: key.id }).updateFirst({ rights: ["inventory_read"] });
      expect(await mayStill()).toBe(false);
      await db.ApiToken.where({ id: key.id }).updateFirst({ rights: ["inventory", "inventory_read"], revokedAt: new Date() });
      await runImportJob(db, job, mayStill);
      expect(await db.InventoryRun.select("state", "done").all()).toEqual([{ state: "failed", done: 0 }]);
      expect(await count(db.InventoryProposal)).toBe(0);
      expect(await count(db.Asset.where({ kind: "scan" }))).toBe(0);

      // Given back, the same file goes on where it was.
      await db.ApiToken.where({ id: key.id }).updateFirst({ revokedAt: null });
      await db.Job.where({ id: job.id }).updateFirst({ status: "done" });
      await trust([aster]);
      expect(await upload(key, many)).toMatchObject({ run });
      const next = there(await db.Job.where({ type: IMPORT_JOB, status: "queued" }).first());
      await runImportJob(db, next, mayStill);
      expect(await things()).toBe(2001);
      expect(await agentInventoryRun(await key.as("inventory"), run!.id)).toMatchObject({ state: "done", counts: { created: 2001 } });
    }, 60_000);
  });

  describe("a screenshot", () => {
    const about = (o: object = {}) => agentPictureAbout.parse({ caption: "The sign-in page", ...o });
    /** An asset of each customer, and a key for the first. */
    const known = async () => {
      const both = await make(BOTH, [aster, orbit]);
      await trust([aster, orbit]);
      await send(both, [ip("10.42.16.24")], { customer: "ASTER" });
      await send(both, [ip("10.42.16.24")], { customer: "ORBIT" });
      return { key: await make(BOTH, [aster]), mine: await read(both, "10.42.16.24", { customer: "ASTER" }), theirs: await read(both, "10.42.16.24", { customer: "ORBIT" }) };
    };

    it("is kept once, for the team only, and is only described to a program", async () => {
      const { key, mine } = await known();
      const first = await addAssetPicture(await key.as("inventory"), mine.id, PNG, "../login.png", about({ service: "443", url: "https://portal.aster.example/login" }));
      expect(first).toMatchObject({ already: false, audit: { action: "added_asset_image" } });
      expect(await addAssetPicture(await key.as("inventory"), mine.id, PNG, "again.png", about({ service: "443/tcp" }))).toMatchObject({ already: true, screenshotId: first.screenshotId, audit: null });
      await addAssetPicture(await key.as("inventory"), mine.id, OTHER, "other.png", about());
      expect(await db.InventoryImage.where({ id: first.screenshotId }).select("visibility", "addedById").include("file", (f) => f.select("originalName")).first()).toEqual({ visibility: "internal", addedById: null, file: { originalName: "login.png" } });
      const listed = await agentAssetPictures(await key.as(), mine.id);
      expect(listed).toHaveLength(2);
      expect(listed.find((i) => i.id === first.screenshotId)).toMatchObject({ caption: "The sign-in page", service: { port: 443, transport: "tcp" }, shared: false, source: "Recon" });
      expect((await read(key, mine.id)).screenshots).toBe(2);
    });

    it("goes nowhere else, and with nothing less than both permissions", async () => {
      const { key, mine, theirs } = await known();
      const add = async (k: Key, id: string, o: object = {}, file = PNG) => addAssetPicture(await k.as("inventory"), id, file, "a.png", about(o));
      await expect(add(key, theirs.id)).rejects.toMatchObject({ statusCode: 404 });
      await expect(agentAssetPictures(await key.as(), theirs.id)).rejects.toMatchObject({ statusCode: 404 });
      await expect(add(key, mine.id, { service: "8443" })).rejects.toMatchObject(refused(400, "8443/tcp isn't on"));
      const { id: serviceId } = there(await db.InventoryService.where({ assetId: theirs.id }).select("id").first());
      await expect(add(key, mine.id, { serviceId })).rejects.toMatchObject({ statusCode: 400 });
      await expect(add(key, mine.id, {}, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).rejects.toMatchObject({ statusCode: 415 });
      const blind = await make(["inventory"], [aster]);
      await expect(add(blind, mine.id)).rejects.toMatchObject({ statusCode: 403 });
      expect(agentMayUse(await blind.as(), "report_api_schema")).toBe(false);
      expect(agentMayUse(await blind.as(), "add_asset_screenshot")).toBe(false);
      expect(agentMayUse(await key.as(), "add_asset_screenshot")).toBe(true);
      await expect((await make(["inventory_read"], [aster])).as("inventory")).rejects.toMatchObject({ statusCode: 403 });
      await trust([orbit]);
      await expect(add(key, mine.id)).rejects.toMatchObject({ statusCode: 409 });
      await letSource({ customers: [aster], sees: "review" });
      await expect(add(key, mine.id)).rejects.toMatchObject(refused(403, "trust"));
      expect(await count(db.InventoryImage)).toBe(0);
    });

    it("comes with a pass, which ends with the key", async () => {
      vi.stubEnv("NUXT_PUBLIC_ORIGIN", "https://flawtrail.example");
      const { key, mine } = await known();
      // Over MCP the key is asked for in another way, and is the same caller.
      vi.stubEnv("NUXT_PUBLIC_ORIGIN", "");
      const me = await key.as("inventory");
      vi.stubEnv("NUXT_PUBLIC_ORIGIN", "https://flawtrail.example");
      const pass = uploadPass(me, { screenshot: await agentPicturePlace(me, agentScreenshotSchema.parse({ asset: "10.42.16.24", caption: "The sign-in page", service: "443" })) });
      vi.stubEnv("NUXT_PUBLIC_ORIGIN", "");
      const bearer = pass.header.replace(/^.*Bearer /, "");
      expect(await receiveUpload(event(bearer, PNG), "login.png")).toMatchObject({ assetId: mine.id, already: false });
      await db.ApiToken.where({ id: key.id }).updateFirst({ rights: ["inventory_read"] });
      await expect(receiveUpload(event(bearer, OTHER), "login.png")).rejects.toMatchObject({ statusCode: 403 });
      await db.ApiToken.where({ id: key.id }).updateFirst({ revokedAt: new Date() });
      await expect(receiveUpload(event(bearer, OTHER), "login.png")).rejects.toMatchObject({ statusCode: 401 });
      expect(await count(db.InventoryImage)).toBe(1);
    });
  });

  it("says nothing about the deliveries of others", async () => {
    const both = await make(BOTH, [aster, orbit]);
    const mine = (await send(both, [ip("10.42.16.24")], { customer: "ORBIT" })).run!.id;
    const one = await make(BOTH, [aster]);
    await expect(agentInventoryRun(await one.as(), mine)).rejects.toMatchObject({ statusCode: 404 });
    const me = await person("emil");
    const b = newOwnKeySchema.parse({ name: "Mine", rights: BOTH, all: false, inventoryOf: ["*"] });
    await checkOwnKey(me, b);
    const { secret } = await db.transaction((tx) => issueToken(tx, me, me, b));
    const own = await requireApiToken(event(secret), "inventory");
    await expect(agentInventoryRun(own, mine)).rejects.toMatchObject({ statusCode: 404 });
    // What they send with a key of their own has their name.
    await receiveAssets(event(), own, agentInventoryReport.parse({ customer: "ASTER", assets: [ip("10.42.16.31")] }), { preview: false });
    expect(await db.InventorySource.where({ key: "agent:emil" }).select("name").first()).toEqual({ name: "Emil" });
  });

  describe("ends at once", () => {
    it("when the key is revoked", async () => {
      const key = await make(BOTH, [aster]);
      expect(await callerAgain(key.id)).toMatchObject({ rights: BOTH });
      await revokeKey(event(), await person("aisha"), { id: key.id });
      await expect(key.as()).rejects.toMatchObject({ statusCode: 401 });
      expect(await callerAgain(key.id)).toBeNull();
    });

    it("when whoever gave it can't do that any more", async () => {
      const key = await make(BOTH, [aster], { by: "emil" });
      await db.User.where({ id: "emil" }).updateFirst({ roleId: "reader" });
      await expect(key.as("inventory")).rejects.toMatchObject(refused(403));
      expect((await search(key)).total).toBe(0);
      await db.User.where({ id: "emil" }).updateFirst({ roleId: "tester" });
      await expect(key.as("inventory_read")).rejects.toMatchObject(refused(403));
      await db.User.where({ id: "emil" }).updateFirst({ roleId: "editor", isActive: false });
      for (const need of BOTH) await expect(key.as(need)).rejects.toMatchObject({ statusCode: expect.any(Number) });
    });

    it("when the customer is archived", async () => {
      const key = await make(BOTH, [aster]);
      await db.Customer.where({ id: aster }).updateFirst({ archived: true });
      await expect(search(key)).rejects.toMatchObject({ statusCode: 404 });
      await expect(send(key, [ip("10.42.16.24")])).rejects.toMatchObject({ statusCode: 404 });
    });
  });
});
