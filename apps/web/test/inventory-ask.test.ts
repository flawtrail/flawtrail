import type { Permission } from "@flawtrail/core";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { closeDb, json, there } from "@flawtrail/db";
import { addInventoryDefaults, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabase } from "../../worker/test/database";

// The assistant in the asset inventory, and which hosts a vulnerability affects. Who may ask, what is sent to the provider,
// which is never anything from the inventory, and what is linked to a finding. Against a real PostgreSQL in a database of
// its own, with a stand-in for the provider.

const sent: { system: string; user: string }[] = [];
let answers: string[] = [];
vi.mock("../server/utils/ai", () => ({
  aiErrorMessage: (e: Error) => e.message,
  aiStream: async function* (_: unknown, req: { system: string; user: string }) {
    sent.push(req);
    yield answers.shift() ?? "";
  },
}));
await testDatabase("_web_inv_ask_test");
const { account, ask, emptied, told } = await import("./endpoints");
const { demoRoute } = await import("../server/utils/demo");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
vi.stubGlobal("requirePermission", async (e: { as: string }, p: Permission) => {
  const user = await account(e.as);
  if (!can(user, p)) throw sayError(403, "role");
  return user;
});
vi.stubGlobal("languageOf", async () => "nb");
vi.stubGlobal("throttle", async () => undefined);
vi.stubGlobal("collabRooms", { recheck: async () => {}, flush: async () => {} });
vi.stubGlobal("tellInventory", async () => {});
vi.stubGlobal("sendEvents", async (_: unknown, run: (send: (type: string, data: unknown) => void, signal: AbortSignal) => Promise<void>, onError: (e: unknown) => string) => {
  const events: { type: string; data: unknown }[] = [];
  const send = (type: string, data: unknown) => void events.push({ type, data });
  await run(send, new AbortController().signal).catch((e) => send("error", { message: onError(e) }));
  return events;
});

const ADVISORY = "nginx 1.3.9 to 1.25.3 with the HTTP/3 module. Fixed in 1.25.4.";
const READ = JSON.stringify({ products: [{ kind: "software", names: ["nginx"], vendor: "F5", versions: ["<=1.25.3", "<1.27.9"] }], ports: ["443/udp"], check: ["Modulen for HTTP/3 må være på."], why: "Første setning." });
const SEARCH = JSON.stringify({ list: "hosts", search: "service:https owner:none", missing: [] });

describe.skipIf(!process.env.TEST_DATABASE_URL)("finding what a vulnerability affects", () => {
  let aster: string;
  let orbit: string;
  let engagement: string;
  let finding: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("lead", ["ai.use", "engagements.view_all", "engagements.manage", "findings.write", "systems.view_all", "inventory.view_all", "inventory.edit"]);
    await role("reader", ["engagements.view_all", "inventory.view_all"]);
    await role("writer", ["ai.use", "engagements.view_all", "findings.write"]);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    await db.Group.create({ id: "platform", name: "Platform" });
    for (const id of ["lead", "reader", "writer"]) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId: id });
    await db.OrgSettings.upsert({ create: { id: "org" }, update: {} } as never);
    const source = await sourceFor(db, "import", "import:nmap", "Nmap", { ...usualRules("import"), exposure: "auto" });
    const give = (customerId: string, assets: AssetReport[]) => takeIn(db, { source, customerId, assets });
    const runs = (value: string, version: string | undefined, more: Partial<AssetReport> = {}, ports = [443]) => ({ type: "ip", value, services: ports.map((port) => ({ port, name: "https", software: [{ product: "nginx", ...(version && { version }) }] })), ...more }) as AssetReport;
    await give(aster, [
      runs("203.0.113.24", "1.24.0", { hostname: "secret-portal", owner: { group: "Platform" }, tags: ["Hush"], exposure: [{ level: "exposed", how: "direct" }] } as never),
      runs("10.42.16.31", "1.25.1", {}, [443, 8443]),
      runs("10.42.16.32", undefined),
      runs("10.42.16.33", "1.27.0"),
      { type: "ip", value: "10.42.16.34", os: "FortiOS 7.2.1" } as AssetReport,
    ]);
    await give(orbit, [runs("10.42.90.1", "1.24.0")]);
    for (const a of await db.InventoryAsset.select("id", "key").all()) ids[a.key] = a.id;
    const theme = await db.Theme.create({ name: "Plain", draft: json({}) });
    engagement = (await db.Engagement.create({ code: "AST-1", title: "Customer portal", type: "web_app", status: "active", customerId: aster, themeId: theme.id, createdById: "lead" })).id;
    const doc = (text: string) => json({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
    finding = (await db.Finding.create({ engagementId: engagement, title: "Old nginx on the portal", severity: "high", state: "draft", createdById: "lead", affected: ["203.0.113.24"], description: doc("It runs nginx 1.24.0."), steps: doc("Open 203.0.113.24 and look at the header.") } as never)).id;
  });
  afterAll(() => closeDb());
  beforeEach(async () => {
    [sent.length, answers] = [0, []];
    told.mockReset();
    await db.OrgSettings.where({ id: "org" }).updateAndCount({ aiEnabled: true, aiProvider: "openai", aiApiKey: "stored", aiBlockedLabels: ["Secret"] });
    await db.Engagement.where({ id: engagement }).updateAndCount({ aiExcluded: false, label: "" });
  });

  const affected = (query: object, as = "reader") => ask("inventory/affected.get", { as, query: { customer: aster, ...query } });
  const keys = (r: { items: { key: string }[] }) => r.items.map((a) => a.key).sort();

  it("tells what is affected from what nobody knows, and what was found on each", async () => {
    const sure = await affected({ software: "nginx<=1.25.3" });
    expect(sure).toMatchObject({ total: 2, exposed: 1, owners: { most: [{ name: "Platform", count: 1 }], more: false, nobody: 1 } });
    // The ones open to the internet first.
    expect(sure.items[0]).toMatchObject({ key: "203.0.113.24", name: "secret-portal", owner: "Platform", found: [{ port: 443, transport: "tcp", product: "nginx", version: "1.24.0" }] });
    expect(sure.items[1].found.map((s: { port: number }) => s.port)).toEqual([443, 8443]);
    expect(keys(await affected({ software: "nginx<=1.25.3?" }))).toEqual(["10.42.16.32"]);
    expect(await affected({ os: "FortiOS<7.2.6" })).toMatchObject({ total: 1, items: [{ os: "FortiOS 7.2.1", found: [] }] });
    expect(keys(await affected({ software: "nginx<=1.25.3", port: "8443" }))).toEqual(["10.42.16.31"]);
  });

  it("is only for who sees that inventory, and wants something to look for", async () => {
    await expect(affected({ software: "nginx" }, "writer")).rejects.toMatchObject({ statusCode: 403 });
    await expect(affected({})).rejects.toThrow();
    expect(keys(await ask("inventory/affected.get", { as: "reader", query: { customer: orbit, software: "nginx" } }))).toEqual(["10.42.90.1"]);
  });

  it("sends the advisory and nothing of the inventory, and keeps only versions that stand in it", async () => {
    answers = [READ];
    const [done] = await ask("ai/advisory.post", { as: "lead", body: { text: ADVISORY } });
    expect(done).toEqual({ type: "done", data: { products: [{ kind: "software", names: ["nginx"], vendor: "F5", versions: "<= 1.25.3" }], ports: ["443/udp"], check: ["Modulen for HTTP/3 må være på."], why: "Første setning." } });
    answers = [SEARCH];
    expect(await ask("ai/inventory-search.post", { as: "lead", body: { question: "Servers without an owner" } })).toEqual([{ type: "done", data: { list: "hosts", search: "service:https owner:none", missing: [] } }]);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.user).toContain(ADVISORY);
    const all = JSON.stringify(sent);
    for (const own of ["203.0.113", "10.42.16.3", "secret-portal", "Hush", "Platform", "Aster", "Orbit", aster, "FortiOS 7.2.1"]) expect(all, own).not.toContain(own);
    // In the language of whoever asked.
    expect(sent[0]!.system).toContain("in Norwegian Bokmål");
  });

  it("reads a finding without its steps, its targets and its evidence", async () => {
    await db.Evidence.create({ findingId: finding, kind: "http", caption: "Header of secret-portal", request: "GET / HTTP/1.1\nHost: 203.0.113.24", createdById: "lead" } as never);
    answers = [READ];
    expect(await ask("ai/advisory.post", { as: "lead", body: { findingId: finding } })).toMatchObject([{ type: "done" }]);
    expect(sent[0]!.user).toContain("Old nginx on the portal\n\nIt runs nginx 1.24.0.");
    expect(sent[0]!.user).not.toMatch(/203\.0\.113|secret-portal|look at the header/);
  });

  it("records that AI was used, and not for what", async () => {
    answers = [READ, SEARCH, READ];
    await ask("ai/advisory.post", { as: "lead", body: { text: ADVISORY } });
    await ask("ai/inventory-search.post", { as: "lead", body: { question: "Servers without an owner" } });
    await ask("ai/advisory.post", { as: "lead", body: { findingId: finding } });
    expect(told.mock.calls.map(([a]) => a)).toMatchObject([
      { action: "used_ai", entityType: "inventory", entityId: null, metadata: { action: "read_advisory", provider: "openai", attempts: 1 } },
      { action: "used_ai", entityType: "inventory", metadata: { action: "write_inventory_search" } },
      { action: "used_ai", entityType: "finding", entityId: finding, findingId: finding, engagementId: engagement, metadata: { action: "read_advisory" } },
    ]);
    expect(JSON.stringify(told.mock.calls)).not.toMatch(/nginx|owner/);
  });

  it("asks once more after an answer it can't use, and then says so", async () => {
    answers = ["Here is what I think.", SEARCH];
    expect(await ask("ai/inventory-search.post", { as: "lead", body: { question: "x" } })).toMatchObject([{ type: "done" }]);
    answers = ["location:France", "country:France", SEARCH];
    expect(await ask("ai/inventory-search.post", { as: "lead", body: { question: "x" } })).toEqual([{ type: "error", data: { message: "Svaret fra AI-en kunne ikke brukes. Prøv igjen." } }]);
    expect(sent).toHaveLength(4);
  });

  it.each<[string, number, string, () => object | Promise<unknown>]>([
    ["without the right to use AI", 403, "reader", () => ({})],
    ["without the inventory", 403, "writer", () => ({})],
    ["when AI is off", 409, "lead", () => db.OrgSettings.where({ id: "org" }).updateAndCount({ aiEnabled: false })],
    ["when no provider is set up", 409, "lead", () => db.OrgSettings.where({ id: "org" }).updateAndCount({ aiApiKey: "" })],
  ])("refuses %s, and sends nothing", async (_, statusCode, as, change) => {
    await change();
    await expect(ask("ai/advisory.post", { as, body: { text: ADVISORY } })).rejects.toMatchObject({ statusCode });
    await expect(ask("ai/inventory-search.post", { as, body: { question: "x" } })).rejects.toMatchObject({ statusCode });
    expect(sent).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it("refuses a finding that is kept away from AI, or isn't theirs to change", async () => {
    const read = (as = "lead") => ask("ai/advisory.post", { as, body: { findingId: finding } });
    await db.Engagement.where({ id: engagement }).updateAndCount({ aiExcluded: true });
    await expect(read()).rejects.toMatchObject({ statusCode: 403 });
    await db.Engagement.where({ id: engagement }).updateAndCount({ aiExcluded: false, label: "Secret" });
    await expect(read()).rejects.toMatchObject({ statusCode: 403 });
    await expect(ask("ai/advisory.post", { as: "lead", body: { findingId: "nope" } })).rejects.toMatchObject({ statusCode: 404 });
    expect(sent).toEqual([]);
  });

  it("isn't there in a demo", () => {
    for (const path of ["/api/ai/advisory", "/api/ai/inventory-search"]) expect(demoRoute("POST", path)).toBeNull();
  });

  it("links the ones somebody chose, once, and none that aren't this customer's", async () => {
    const link = (assets: object[], as = "lead") => ask("findings/[id]/assets/several.post", { as, id: finding, body: { assets } });
    const service = there(await db.InventoryService.where({ assetId: ids["203.0.113.24"]! }).first()).id;
    const two = [{ assetId: ids["203.0.113.24"], serviceId: service }, { assetId: ids["10.42.16.31"] }];
    await expect(link([...two, { assetId: ids["10.42.90.1"] }])).rejects.toMatchObject({ statusCode: 404 });
    await expect(link(two, "reader")).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.InventoryFinding.where({ findingId: finding }).all()).toEqual([]);
    expect(await link(two)).toEqual({ linked: 2 });
    expect(await link(two)).toEqual({ linked: 0 });
    expect((await db.InventoryFinding.where({ findingId: finding }).all()).map((l) => l.serviceId).sort()).toEqual([null, service].sort());
    expect(told.mock.calls.map(([a]) => a.action)).toEqual(["linked_asset", "linked_asset"]);
  });
});
