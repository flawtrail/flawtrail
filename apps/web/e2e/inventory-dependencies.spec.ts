import { randomBytes } from "node:crypto";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { closeDb, db, sql, contains, there } from "@flawtrail/db";
import { inventoryLink } from "@flawtrail/plugin-kit";
import { deleteInventoryOf, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

import type { RelationshipPage } from "../server/utils/inventory/relationships";

const mark = randomBytes(4).toString("hex");
const NAME = `Dependencies ${mark}`;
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
      await tx.Customer.where({ id }).deleteFirst();
    });
  const agents = (await db.User.where((u) => contains(u.name, mark)).select("id").all()).map((u) => u.id);
  await db.InventorySource.where((s) => s.key.in(agents.map((id) => `agent:${id}`))).deleteAndCount();
  await db.InventorySource.where({ key: `plugin:registry-${mark}` }).deleteAndCount();
  await db.ActivityEvent.where((a) => a.actorId.in(agents)).deleteAndCount();
  await db.ApiToken.where((t) => contains(t.name, mark)).deleteAndCount();
  await db.User.where((u) => u.id.in(agents)).deleteAndCount();
});
test.afterAll(() => closeDb());

const host = { type: "application", value: "Customer portal" };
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
  return { agent, url, source };
}

async function fixture() {
  const { agent, url, source } = await reportingAgent();
  const apps = ["Customer portal", "Payment API", "Payments DB", "Mobile app", "Identity API", "Partner portal", "web-prod-01", "prod-app-01"];
  await ok(await agent.post(url, { data: report(apps.map(value => ({ type: "application", value }))) }));
  const rows = await db.InventoryAsset.where({ customerId: aster.id }).select("id", "name", "key", "spaceId").all();
  const id = (name: string) => there(rows.find(r => r.key === name.toLowerCase()) ?? null).id;
  const portal = id("Customer portal"), payment = id("Payment API"), mobile = id("Mobile app");
  const api = (key: string) => "/api/inventory/assets/" + key + "/relationships";
  const add = async (from: string, to: string, kind = "uses", note = "") =>
    ok<{ relationshipId: string; version: string; already: boolean }>(await admin.post(api(from), { data: { action: "add", from, to, kind, note } }));
  const list = async (key: string, params = "") => ok<RelationshipPage>(await admin.get(api(key) + params));
  return { source, agent, api, url, id, add, list, portal, payment, mobile, space: rows[0]!.spaceId };
}

test("one dependency appears at both ends, on the graph and in MCP with its retained history", async ({ page }, info) => {
  const { agent, id, add, list, portal, payment, mobile } = await fixture();
  const phone = info.project.name === "mobile";
  const shots = process.env.DEPENDENCY_SHOTS;
  if (shots) {
    await db.Customer.where({ id: aster.id }).updateFirst({ name: "Aster Payments" });
    if (!phone) await page.setViewportSize({ width: 1640, height: 1080 });
  }
  async function shot(name: string) {
    if (!shots) return;
    await page.evaluate(() => document.fonts.ready);
    if (name === "history") await page.locator(".sk-toast").first().waitFor({ state: "hidden" });
    await page.waitForTimeout(320);
    await page.screenshot({ path: shots + "/dependencies-" + name + (phone ? "-mobile" : "-desktop") + ".png", animations: "disabled", scale: "css" });
  }
  const agentAdds = async (from: string, to: string, kind: string) => {
    const result = await use(agent, "add_asset_relationship", { from, to, kind });
    expect(result.error, result.text).toBeUndefined();
  };
  const registry = await sourceFor(db, "plugin", `plugin:registry-${mark}`, "Service registry", { customers: [aster.id], sees: "auto" });
  await takeIn(db, { customerId: aster.id, source: registry, assets: [
    inventoryLink({ type: "application", value: "Payment API" }, "stores_in", { type: "application", value: "Payments DB" }),
  ] });
  const discovered = (await list(payment)).items.find(r => r.asset.id === id("Payments DB"));
  expect(discovered).toMatchObject({ source: "plugin", sourceName: "Service registry", kind: "stores_in" });
  await agentAdds("Payment API", "Identity API", "authenticates_with");
  await agentAdds(mobile, payment, "uses");
  await agentAdds(payment, id("prod-app-01"), "runs_on");
  await agentAdds(portal, id("Identity API"), "authenticates_with");
  await add(id("Partner portal"), portal);
  await add(portal, id("web-prod-01"), "runs_on");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const pane = page.getByRole("dialog");
  const paymentRow = page.getByRole("button", { name: /Payment API.*uses/i }).first();
  const open = async (asset: string) => {
    await page.goto("/inventory/" + asset + "?tab=dependencies");
    await hydrated(page);
    await expect(button("Add relationship")).toBeVisible();
    await page.getByRole("tab", { name: /Dependencies/ }).scrollIntoViewIfNeeded();
  };
  await open(portal);
  await button("Add relationship").click();
  await pane.locator("input").first().fill("payment api");
  await pane.getByRole("option", { name: /Payment API/i }).first().click();
  await pane.locator("textarea").first().fill("Checkout and refunds");
  await shot("editor");
  await pane.getByRole("button", { name: "Add relationship", exact: true }).click();
  await expect(pane).toHaveCount(0);
  await expect(paymentRow).toBeVisible();
  await expectNoHorizontalOverflow(page);
  if (phone && shots) {
    await page.getByRole("tab", { name: /Dependencies/ }).evaluate(el => el.scrollIntoView({ block: "start" }));
    await page.getByText("Relationship added", { exact: true }).first().waitFor({ state: "hidden" });
    await shot("portal");
  }
  const linked = (await list(portal)).items.find(r => r.asset.id === payment)!;
  expect(linked).toMatchObject({ outgoing: true, note: "Checkout and refunds" });
  expect((await list(payment)).items.find(r => r.asset.id === portal)).toMatchObject({ outgoing: false, id: linked.id });
  await open(payment);
  await page.getByRole("button", { name: /Payments DB.*Plugin/i }).first().click();
  await expect(page.getByText("Plugin · Service registry", { exact: true })).toBeVisible();
  await shot("plugin");
  if (phone) {
    await page.keyboard.press("Escape");
    await expect(pane).toHaveCount(0);
  }
  await page.getByRole("button", { name: /Customer portal.*uses/i }).first().click();
  await expect(button("Open Customer portal")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot("payment");
  await button("Edit note").click();
  await page.locator("textarea:visible").first().fill("Handles checkout and refunds.");
  await button("Save note").click();
  if (phone) {
    await expect(pane).toHaveCount(0);
    await page.getByRole("button", { name: /Customer portal.*uses/i }).first().click();
  }
  await expect(button("Edit note")).toBeVisible();
  await button("End relationship").click();
  await button("End relationship").click();
  if (phone) await expect(pane).toHaveCount(0);
  await expect.poll(async () => (await list(payment)).incoming).toBe(1);
  await expect(page.getByRole("button", { name: /Customer portal.*uses/i })).toHaveCount(0);
  await button("Ended").click();
  await expect(page.getByText("Ended relationships", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Customer portal.*uses/i }).first().click();
  const historyToggle = page.locator("summary").filter({ hasText: "Relationship history" });
  await historyToggle.evaluate(el => el.scrollIntoView({ block: "center" }));
  if (phone) await historyToggle.tap();
  else await historyToggle.press("Enter");
  await expect(page.locator("details[open] li")).toHaveCount(3);
  await shot("history");
  await button("Restore relationship").click();
  await expect(page.getByRole("button", { name: /Customer portal.*uses/i }).first()).toBeVisible();
  await expect.poll(async () => (await list(portal)).items.some(r => r.id === linked.id)).toBe(true);
  const history = await use(agent, "list_asset_relationships", { asset: portal, relationshipId: linked.id });
  expect(history.error, history.text).toBeUndefined();
  expect((history.value as unknown as RelationshipPage).items[0]!.history.map(h => h.action)).toEqual(["add", "edit", "end", "add"]);
  const graph = await use(agent, "get_asset_graph", { asset: payment, direction: "incoming", hops: 1 });
  expect(graph.text).toContain(portal);
  expect(graph.text).not.toContain("Payments DB");
});

test("connect assets on the canvas by dragging or tapping, then inspect the link", async ({ page }, info) => {
  const { add, list, payment, portal, id } = await fixture();
  const phone = info.project.name === "mobile";
  if (process.env.DEPENDENCY_SHOTS) {
    await db.Customer.where({ id: aster.id }).updateFirst({ name: "Aster Payments" });
    if (!phone) await page.setViewportSize({ width: 1640, height: 1010 });
  }
  await add(portal, id("Identity API"), "authenticates_with");
  await add(payment, id("Identity API"), "authenticates_with");
  await add(payment, id("Payments DB"), "stores_in");
  await page.goto("/inventory/graph?customer=" + aster.id + "&asset=" + portal);
  await hydrated(page);
  const card = (label: string) => page.locator("button[data-card]").filter({ hasText: label });
  const pane = page.getByRole("dialog");
  const shot = async (name: string) => {
    if (!process.env.DEPENDENCY_SHOTS) return;
    await page.waitForTimeout(250);
    await page.screenshot({ path: process.env.DEPENDENCY_SHOTS + "/dependencies-" + name + (phone ? "-mobile" : "-desktop") + ".png", scale: "css", animations: "disabled" });
  };
  await expect(card("Payment API")).toBeVisible();
  if (phone) {
    await card("Customer portal").tap();
    await page.locator("aside").getByRole("button", { name: "Add relationship" }).tap();
    await pane.locator("input").first().fill("payment api");
    await pane.getByRole("option", { name: /Payment API/i }).first().tap();
  } else {
    await card("Customer portal").hover();
    const handle = page.getByRole("button", { name: "Connect Customer portal", exact: true });
    const origin = (await handle.boundingBox())!, target = (await card("Payment API").boundingBox())!;
    await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 40, target.y + 20, { steps: 15 });
    await shot("drag");
    await page.mouse.up();
  }
  await expect(pane).toContainText("Payment API");
  await pane.locator("textarea").first().fill("Checkout and refunds");
  await shot("graph-editor");
  await pane.getByRole("button", { name: "Add relationship", exact: true }).click();
  await expect(pane).toHaveCount(0);
  await expect.poll(async () => (await list(portal)).items.map(r => r.asset.id)).toContain(payment);
  await expectNoHorizontalOverflow(page);
  if (phone) await page.locator("aside").getByRole("button", { name: /uses.*Payment API/ }).tap();
  else await page.getByRole("button", { name: "uses", exact: true }).click();
  await expect(pane).toContainText("Checkout and refunds");
  await expect(pane.getByRole("button", { name: "End relationship" })).toBeVisible();
});

test("permission boundaries, idempotency, inactive periods and 5,000 paginated links", async ({}, info) => {
  test.skip(info.project.name === "mobile", "Server checks run once.");
  const { source, agent, api, url, add, list, portal, payment, mobile, space } = await fixture();
  const from = portal, to = payment;
  const [one, two] = await Promise.all([add(from, to), add(from, to)]);
  expect(one.relationshipId).toEqual(two.relationshipId);
  expect([one.already, two.already].sort()).toEqual([false, true]);
  const { relationshipId, version } = one;
  const call = (data: object) => admin.post(api(from), { data });
  expect((await call({ action: "add", from, to: from, kind: "uses" })).status()).toBe(400);
  expect((await call({ action: "edit", relationshipId, version: "stale", note: "ignored" })).status()).toBe(409);
  expect((await admin.post(api(mobile), { data: { action: "end", relationshipId, version } })).status()).toBe(404);
  const end = { action: "end", relationshipId, version };
  expect((await use(agent, "remove_asset_relationship", { asset: from, relationshipId, version })).error).toBeTruthy();
  await ok(await call(end));
  await ok(await agent.post(url, { data: report([{ ...host, relations: [{ kind: "uses", to: { type: "application", value: "Payment API" } }] }]) }));
  expect((await list(from)).items).toHaveLength(0);
  expect((await list(to, "?status=ended")).items).toHaveLength(1);
  await db.InventoryRelation.where({ id: relationshipId }).updateFirst({ firstSeenAt: new Date("2020-01-01"), endedAt: new Date("2020-01-15") });
  expect((await add(from, to)).relationshipId).toBe(relationshipId);
  const graph = async (at: string) => use(agent, "get_asset_graph", { asset: from, direction: "outgoing", at });
  expect((await graph("2020-01-04")).text).toContain(to);
  const during = await graph("2020-01-20");
  expect(during.error, during.text).toBeUndefined();
  expect(during.text).not.toContain(to);

  const addAgent = () => use(agent, "add_asset_relationship", { from: mobile, to, kind: "uses" });
  const r = await addAgent();
  expect(r.error, r.text).toBeUndefined();
  expect((await addAgent()).value?.already).toBe(true);
  const ended = await use(agent, "remove_asset_relationship", { asset: to, relationshipId: r.value!.relationshipId, version: r.value!.version });
  expect(ended.error, ended.text).toBeUndefined();
  expect((await list(mobile)).items).toHaveLength(0);
  await db.InventorySource.where({ id: source.id }).updateFirst({ rules: { ...(source.rules as object), sees: "review" } });
  expect((await addAgent()).error).toBeTruthy();
  const foreign = await db.InventoryAsset.create({ type: "application", name: "Other team", key: "other team", customerId: orbit.id, spaceId: space });
  expect((await call({ action: "add", from, to: foreign.id, kind: "uses" })).status()).toBe(404);
  expect((await use(agent, "list_asset_relationships", { asset: foreign.id })).error).toBeTruthy();
  await db.run(sql`WITH added AS (
    INSERT INTO "InventoryAsset" (id, "spaceId", "customerId", type, key, name, "updatedAt")
    SELECT ${mark}::text || i, ${space}, ${aster.id}, 'application', 'client-' || i, 'Client ' || i, now()
    FROM generate_series(1, 5000) i RETURNING id
  ) INSERT INTO "InventoryRelation" (id, "fromId", "toId", kind, "firstSeenAt", "lastSeenAt")
    SELECT id, id, ${to}, 'uses', now(), now() FROM added`);
  const start = performance.now();
  const page1 = await list(to);
  console.log("5,001 incoming links, first page", Math.round(performance.now() - start), "ms,", Buffer.byteLength(JSON.stringify(page1)), "bytes");
  expect(page1.incoming).toBe(5001);
  expect(page1.items.length).toBe(20);
  expect(page1.nextPage).toBe(2);
  expect(page1.items.every(r => !r.history.length)).toBe(true);
  const page2 = await list(to, "?page=2");
  expect(new Set([...page1.items, ...page2.items].map(r => r.id)).size).toBe(40);
  expect((await list(to, "?q=Client%205000")).items).toHaveLength(1);
});
