import { randomBytes } from "node:crypto";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { closeDb, db, sql, contains, there } from "@flawtrail/db";
import { deleteInventoryOf } from "@flawtrail/db/inventory";
import { use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

import type { AssetGraphData } from "../server/utils/inventory/graph";

const mark = randomBytes(4).toString("hex");
const NAME = `Graph ${mark}`;
const contexts: APIRequestContext[] = [];
let admin: APIRequestContext;
let withKey: (secret: string) => Promise<APIRequestContext>;
let aster: { id: string; name: string; key: string };
let orbit: typeof aster;

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  admin = await apiAs(playwright, baseURL!, "admin");
  contexts.push(admin);
  withKey = async (secret) => {
    const c = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } });
    contexts.push(c);
    return c;
  };
  const make = (name: string, key: string) => db.Customer.select("id", "name", "key").create({ name: `${name} ${mark}`, key: `${key}${mark}`.toUpperCase() });
  aster = await make("Aster Payments", "A");
  orbit = await make("Orbit AS", "O");
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  for (const { id } of [aster, orbit].filter(Boolean))
    await db.transaction(async (tx) => {
      await deleteInventoryOf(tx, id);
      await tx.Engagement.where({ customerId: id }).deleteAndCount();
      await tx.Customer.where({ id }).deleteFirst();
    });
  const agents = (await db.User.where((u) => contains(u.name, mark)).select("id").all()).map((u) => u.id);
  await db.InventorySource.where((s) => s.key.in(agents.map((id) => `agent:${id}`))).deleteAndCount();
  await db.ActivityEvent.where((a) => a.actorId.in(agents)).deleteAndCount();
  await db.ApiToken.where((t) => contains(t.name, mark)).deleteAndCount();
  await db.User.where((u) => u.id.in(agents)).deleteAndCount();
});
test.afterAll(() => closeDb());

const host = { type: "ip", value: "10.42.16.24", services: [{ port: 443, name: "https" }] };
const report = (assets: object[], more: object = {}) => ({ format: "flawtrail.inventory/1", assets, ...more });
const ok = async <T = Record<string, unknown>>(r: APIResponse): Promise<T> => {
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
};

async function reportingAgent() {
  const { token } = await ok<{ token: { secret: string } }>(await admin.post("/api/agents", {
    data: { name: NAME, token: { name: NAME, rights: ["inventory", "inventory_read"], all: false, engagementIds: [], inventoryOf: [aster.id], expiresInDays: 1 } },
  }));
  const agent = await withKey(token.secret);
  const url = "/api/v1/inventory/assets";
  await ok(await agent.post(url, { data: report([host]) }));
  const { id } = there(await db.User.where({ name: NAME }).select("id").first());
  const source = there(await db.InventorySource.where({ key: `agent:${id}` }).first());
  await db.InventorySource.where({ id: source.id }).updateFirst({ rules: { ...(source.rules as object), creates: "auto" } });
  return { agent, url };
}

async function fixture() {
  const { agent, url } = await reportingAgent();
  const certificate = { sha256: "b".repeat(64), names: ["*.aster.example"] };
  const domains = ["api.aster.example", "pay.aster.example"].map(value => ({
    type: "domain", value, relations: [{ kind: "resolves_to", to: { type: "ip", value: host.value } }],
  }));
  const endpoints = ["/v1/balance", "/v1/payments", "/v1/invoices", "/v1/receipts"].map(path => ({
    path, method: "GET", host: domains[0]!.value, responseSample: { id: "private-sample" },
  }));
  await ok(await agent.post(url, { data: report([
    { ...host, exposure: [{ level: "internal" }], owner: "Platform team", services: [
      { port: 443, name: "https", tls: true, endpoints, certificate }, { port: 22, name: "ssh" },
    ] },
    { type: "ip", value: "10.42.16.25", services: [{ port: 443, certificate }] },
    { type: "network", value: "10.42.16.0/24" }, ...domains,
  ]) }));
  const asset = there(await db.InventoryAsset.where({ key: host.value, customerId: aster.id }).first());
  await db.InventoryAsset.where({ id: asset.id }).updateFirst({ exposure: "internal" });
  if (!await db.InventoryContact.where({ assetId: asset.id, field: "asset_owner" }).first()) {
    await db.InventoryContact.create({ assetId: asset.id, field: "asset_owner", name: "Platform team" });
  }
  const adminId = there(await db.User.where({ email: seedAdmin().email }).select("id").first()).id;
  const theme = there(await db.Theme.select("id").first());
  const engagement = await db.Engagement.create({ code: "AS-" + mark.toUpperCase(), title: "Payments API", type: "web_app", status: "active",
    customerId: aster.id, themeId: theme.id, createdById: adminId });
  const finding = await db.Finding.create({ engagementId: engagement.id, number: 1, title: "Missing auth", severity: "high", state: "ready", createdById: adminId });
  const service = there(await db.InventoryService.where({ assetId: asset.id, port: 443 }).first());
  await db.InventoryFinding.create({ key: finding.id + ":" + asset.id + ":" + service.id + ":", findingId: finding.id, assetId: asset.id, serviceId: service.id });
  return { agent, asset, service, graph: "/api/inventory/assets/" + asset.id + "/graph" };
}

test("asset picker ignores stale choices while the next result is pending", async ({ page }) => {
  const { asset } = await fixture();
  await page.goto("/inventory/graph?customer=" + aster.id + "&asset=" + asset.id);
  await hydrated(page);
  await page.getByRole("button", { name: "Find an asset", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const box = dialog.getByRole("combobox", { name: "Find an asset" });
  await box.fill("pay.aster");
  const previous = dialog.getByRole("option", { name: /pay\.aster/ }).first();
  await expect(previous).toBeVisible();

  const pending = Promise.withResolvers<void>();
  await page.route("**/api/inventory/assets?*", async route => {
    if (new URL(route.request().url()).searchParams.get("q") === "api.aster") await pending.promise;
    await route.continue();
  });
  try {
    await box.fill("api.aster");
    await box.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(previous).toHaveCount(0);
  } finally {
    pending.resolve();
  }
  await expect(dialog.getByRole("option", { name: /api\.aster/ }).first()).toBeVisible();
  await box.press("Enter");
  await expect(page.locator("button.root")).toContainText("api.aster.example");
});

test("explore a host, expand its API and pivot through search on desktop and touch", async ({ page }, info) => {
  const { asset, graph } = await fixture();
  const mobile = info.project.name === "mobile";
  const data = await ok<AssetGraphData>(await admin.get(graph));
  expect(data.nodes.map(n => n.kind)).toEqual(expect.arrayContaining(["domain", "service", "api", "certificate", "finding", "network"]));
  const shots = process.env.GRAPH_SHOTS;
  if (shots) {
    await db.Customer.where({ id: aster.id }).updateFirst({ name: "Aster Payments" });
    if (!mobile) await page.setViewportSize({ width: 1640, height: 1030 });
  }
  const shot = async (suffix = "") => {
    if (!shots) return;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    await page.screenshot({ path: shots + "/asset-graph" + suffix + (mobile ? "-mobile" : "") + ".png", animations: "disabled", scale: "css" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const card = (kind: string) => page.locator("button[data-kind='" + kind + "']");
  await page.goto("/inventory/" + asset.id);
  await hydrated(page);
  await button("Graph").click();
  await expect(card("api")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot();
  const root = page.locator("button.root");
  const before = (await root.boundingBox())!;
  if (!mobile) {
    await page.mouse.move(before.x + 10, before.y + 15);
    await page.mouse.down();
    await page.mouse.move(before.x + 50, before.y + 15, { steps: 4 });
    await page.mouse.up();
    expect((await root.boundingBox())!.x).toBeGreaterThan(before.x + 25);
  }
  await button("Zoom in").click();
  expect((await root.boundingBox())!.width).toBeGreaterThan(before.width);
  await button("Fit graph").click();
  if (mobile) await card("api").tap();
  else await card("api").click();
  await expect(button("Show routes")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot("-selection");
  await button("Show routes").click();
  await expect(card("route")).toHaveCount(4);
  await shot("-routes");
  await button("Clear filters").click();
  await expect(card("finding")).toHaveCount(1);
  await button("Filters").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Relationships" }).click();
  await page.getByRole("option", { name: "Services", exact: true }).click();
  await button("Apply filters").click();
  await expect(card("domain")).toHaveCount(0);
  await expect(card("service")).toHaveCount(2);
  await page.getByRole("combobox", { name: "Connection depth" }).click();
  await page.getByRole("option", { name: "1 hop", exact: true }).click();
  await expect(card("api")).toHaveCount(0);
  await button("Full screen").click();
  await button("Exit full screen").click();
  await button("Find an asset").click();
  await dialog.locator("input").first().fill("pay.aster");
  await dialog.getByRole("option").first().click();
  await expect(page.locator("button.root")).toContainText("pay.aster.example");
  await expectNoHorizontalOverflow(page);
  await button("List").click();
  await expect(page).toHaveURL(/\/inventory(\?|$)/);
});

test("MCP respects scope, partial history and a 5,000-neighbour hub stays paged", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "The server does not depend on viewport size.");
  const { agent, asset, graph, service } = await fixture();
  const get = async (args = {}) => {
    const call = await use(agent, "get_asset_graph", { asset: asset.id, ...args });
    expect(call.error, call.text).toBeUndefined();
    expect(call.text).not.toMatch(/Missing auth|private-sample/);
    return call.value as unknown as AssetGraphData;
  };
  const first = await get();
  expect(first.nodes.find(n => n.kind === "api")?.count).toBe(4);
  expect((await get({ hops: 1 })).nodes.some(n => n.kind === "api")).toBe(false);
  expect((await get({ view: "routes", serviceId: service.id })).nodes.filter(n => n.kind === "route")).toHaveLength(4);
  const certificateId = first.nodes.find(n => n.kind === "certificate")!.certificateId;
  expect((await get({ view: "shared", certificateId })).nodes.map(n => n.label)).toContain("10.42.16.25");
  expect((await get({ asset: "10.42.16.0/24" })).nodes.map(n => n.label)).toContain(host.value);
  expect((await use(agent, "get_asset_graph", { asset: asset.id, customer: orbit.key })).error).toBeTruthy();
  expect((await use(agent, "get_asset_graph", { asset: asset.id, view: "routes", serviceId: "other" })).error).toBeTruthy();
  expect((await admin.get(graph + "?hops=3")).status()).toBe(400);
  const old = there(await db.InventoryAsset.where({ customerId: aster.id, key: "pay.aster.example" }).first());
  await db.InventoryRelation.where({ fromId: old.id, toId: asset.id }).updateFirst({
    firstSeenAt: new Date("2020-01-01"), endedAt: new Date("2020-02-01"),
  });
  const past = await get({ at: "2020-01-12" });
  expect(past.nodes.map(n => n.label)).toEqual(expect.arrayContaining([old.key, host.value]));
  expect(past.nodes.some(n => ["api", "owner", "finding"].includes(n.kind))).toBe(false);
  expect((await get()).nodes.map(n => n.label)).not.toContain(old.key);

  // Directly create a large, dense fixture without thousands of HTTP requests.
  await db.run(sql`WITH added AS (
    INSERT INTO "InventoryAsset" (id, "spaceId", "customerId", type, key, name, "updatedAt")
    SELECT ${mark}::text || i, ${asset.spaceId}, ${aster.id}, 'domain', 'site-' || i || '.example', 'Site ' || i, now()
    FROM generate_series(1, 5000) i RETURNING id
  ) INSERT INTO "InventoryRelation" (id, "fromId", "toId", kind, "firstSeenAt", "lastSeenAt")
    SELECT id, id, ${asset.id}, 'resolves_to', now(), now() FROM added`);
  const start = performance.now();
  const hub = await ok<AssetGraphData>(await admin.get(graph + "?view=links&hops=1"));
  const bytes = Buffer.byteLength(JSON.stringify(hub));
  console.log("5,000 new links, first page:", Math.round(performance.now() - start), "ms,", bytes, "bytes");
  expect(bytes).toBeLessThan(16000);
  expect(hub.nextPage).toBe(2);
  const domains = (data: AssetGraphData) => data.nodes.filter(n => n.kind === "domain").map(n => n.id);
  expect(domains(hub)).toHaveLength(10);
  const second = await get({ view: "links", hops: 1, page: 2 });
  expect(new Set([...domains(hub), ...domains(second)]).size).toBe(20);
  expect((await get({ view: "links", page: 501 })).nextPage).toBeNull();

  await page.goto("/inventory/graph?customer=" + aster.id + "&asset=" + asset.id);
  await hydrated(page);
  const domainsOnScreen = page.locator("button[data-kind='domain']");
  await expect(domainsOnScreen).toHaveCount(4);
  const labels = await domainsOnScreen.allTextContents();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  expect(await domainsOnScreen.allTextContents()).not.toEqual(labels);
  await expectNoHorizontalOverflow(page);
});
