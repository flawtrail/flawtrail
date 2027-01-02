import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, contains, db, sql, there, type Row } from "@flawtrail/db";
import { byHand, decide, deleteInventoryOf, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// What agents and scans suggest is answered, a source is paused and disconnected, two assets become one and two again, and
// every value says where it is from. What each answer does to the data is in apps/worker/test/inventory-review.test.ts and
// inventory-merge.test.ts.

let mark: string;
let customer: string;
let name: string;
let scan: Row<"InventorySource">;
let agent: Row<"InventorySource">;
let admin: APIRequestContext;
const contexts: APIRequestContext[] = [];

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  mark = randomBytes(4).toString("hex");
  name = `Aster AS ${mark}`;
  customer = (await db.Customer.select("id").create({ name, key: `R${mark}`.toUpperCase() })).id;
  admin = await apiAs(playwright, baseURL!, "admin");
  contexts.push(admin);
  const all = (mode: "auto" | "review") => ({ customers: [customer], creates: mode, sees: mode, exposure: mode, tags: mode, others: mode });
  scan = await sourceFor(db, "import", `import:${mark}`, `Scan ${mark}`, all("auto"));
  agent = await sourceFor(db, "agent", `agent:${mark}`, `Recon ${mark}`, all("review"));
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  await db.transaction(async (tx) => {
    await deleteInventoryOf(tx, customer);
    await tx.Customer.where({ id: customer }).deleteFirst();
  });
  await db.InventorySource.where((s) => contains(s.key, mark)).deleteAndCount();
  await db.User.where((u) => contains(u.email, mark)).deleteAndCount();
  await db.Role.where((r) => contains(r.name, mark)).deleteAndCount();
});
test.afterAll(() => closeDb());

const PORTAL = "10.42.16.24";
const DATABASE = "10.42.16.40";
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000);
const says = async (source: Row<"InventorySource">, ago: number, ...assets: object[]) => (await takeIn(db, { source, customerId: customer, assets: assets as never, observedAt: day(ago) })).results.map((r) => r.assetId!);
const waiting = () => db.InventoryProposal.where({ customerId: customer, state: "open" }).all();
const question = (page: Page, of: string) => page.getByRole("listitem", { name: of, exact: true });
/** Somebody who reads the whole inventory, and may do nothing else. */
async function reader(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }, baseURL: string) {
  const post = async (path: string, data: unknown) => {
    const r = await admin.post(path, { data });
    expect(r.ok(), await r.text()).toBe(true);
    return (await r.json()) as { id: string };
  };
  const role = await post("/api/roles", { name: `Reads assets ${mark}`, permissions: ["inventory.view_all"] });
  const { password } = seedAdmin();
  const email = `reader-${mark}@review.example`;
  await post("/api/users", { email, name: "Reader", roleId: role.id, password });
  const api = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL } });
  contexts.push(api);
  expect((await api.post("/api/auth/login", { data: { email, password } })).ok()).toBe(true);
  return api;
}

test("suggestions are answered one by one and several at once", async ({ page }) => {
  const [portal] = await says(scan, 20, { type: "ip", value: PORTAL, environment: "Staging", services: [{ port: 443, name: "https", product: "nginx", version: "1.24.0" }] });
  const more = [{ type: "ip", value: PORTAL, environment: "Production", tags: ["Critical"], services: [{ port: 443, name: "https", product: "nginx", version: "1.28.0" }, { port: 8443, name: "https" }] }, { type: "ip", value: "10.42.16.50", hostname: "build-02" }];
  await says(agent, 2, ...more);
  expect(await waiting()).toHaveLength(5);

  await page.goto(`/inventory/review?customer=${customer}`);
  await hydrated(page);
  await expect(page.getByText("5 suggestions are waiting for an answer.")).toBeVisible();
  await expectUsable(page);
  await expectNoHorizontalOverflow(page);

  // Both values are there with who says so. Pressed twice in a hurry, it is one answer.
  const environment = question(page, `${PORTAL}, Environment`);
  await expect(environment).toContainText(/Now\s*Staging\s*Scan .*Suggested\s*Production\s*Recon/s);
  await environment.getByRole("button", { name: "Use the suggestion" }).dblclick();
  await expect(environment).toHaveCount(0);
  await expect(page.getByText("Suggestion accepted").first()).toBeVisible();
  expect(there(await db.InventoryAsset.first({ id: portal })).environment).toBe("Production");

  // Another value than the two.
  const port = question(page, `${PORTAL}, Port 443/tcp`);
  await port.getByRole("button", { name: "Another value" }).click();
  await page.getByLabel("Version").fill("1.29.1");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Your value is saved").first()).toBeVisible();
  await expect(port).toHaveCount(0);
  expect(there(await db.InventoryService.where({ assetId: portal, port: 443 }).first()).version).toBe("1.29.1");

  // Somebody else was quicker: that is said, and nothing is done twice.
  const tags = question(page, `${PORTAL}, Tags`);
  const asked = there((await waiting()).find((p) => p.what === "tags"));
  await decide(db, asked, { do: "dismiss" }, { byId: null });
  await tags.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("Somebody has answered this already.").first()).toBeVisible();
  expect(there(await db.InventoryAsset.first({ id: portal })).tags).toEqual([]);

  // The last two together, with the keyboard where there is one.
  await page.reload();
  await hydrated(page);
  if (isMobile(page)) {
    await page.getByText("Select all on this page").click();
    await page.getByRole("button", { name: "Dismiss 2" }).click();
  } else {
    for (const key of ["j", "x", "j", "x", "d"]) await page.keyboard.press(key, { delay: 60 });
  }
  const dialog = page.getByRole("dialog", { name: "Dismiss 2 suggestions?" });
  await expect(dialog).toContainText("the same suggestions don't come back");
  await dialog.getByRole("button", { name: "Dismiss 2" }).click();
  await expect(page.getByText("Nothing to review")).toBeVisible();
  await says(agent, 1, ...more);
  expect(await waiting()).toHaveLength(0);
  expect(await db.InventoryAsset.where({ customerId: customer, key: "10.42.16.50" }).first()).toBeNull();
});

test("a source is paused and disconnected, and what it said stays", async ({ page, playwright, baseURL }) => {
  await says(scan, 3, { type: "ip", value: PORTAL, hostname: "portal-01" });
  await page.goto(`/inventory/sources?customer=${customer}`);
  await hydrated(page);
  const card = page.getByRole("group", { name: `Scan ${mark}` });
  await expect(card).toContainText(/Assets here\s*1/);
  await expectUsable(page);
  await expectNoHorizontalOverflow(page);
  const choose = async (what: string) => {
    await page.getByRole("button", { name: `More actions for Scan ${mark}` }).click();
    await page.getByRole("menuitem", { name: what, exact: true }).click();
  };
  const state = async () => there(await db.InventorySource.first({ id: scan.id })).state;
  await choose("Pause");
  await expect(card.getByText("Paused")).toBeVisible();
  expect(await state()).toBe("paused");
  await choose("Resume");
  await expect(card.getByText("Paused")).toHaveCount(0);
  await choose("Disconnect");
  const dialog = page.getByRole("dialog", { name: `Disconnect Scan ${mark}?` });
  await expect(dialog).toContainText("history");
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await expect(card.getByText("Disconnected", { exact: true })).toBeVisible();
  expect(await state()).toBe("disconnected");
  expect(there(await db.InventoryAsset.where({ customerId: customer }).first()).hostname).toBe("portal-01");

  // A plugin that had trouble is asked again at once. The others send by themselves.
  const again = (id: string) => admin.post(`/api/inventory/sources/${id}/retry`);
  expect((await again(agent.id)).status()).toBe(400);
  const pluginId = `trial-${mark}`;
  const plugin = await sourceFor(db, "plugin", `plugin:${pluginId}`, `Trial ${mark}`, { customers: [customer] });
  await db.InventorySource.where({ id: plugin.id }).updateFirst({ problem: "It didn't answer." });
  const account = await db.User.create({ email: `${pluginId}@review.example`, name: `Trial ${mark}`, kind: "agent", role: (r) => r.create({ key: pluginId, name: `Trial ${mark}`, permissions: [] }) });
  try {
    await db.Plugin.create({ id: pluginId, enabled: false, accountId: account.id, hookToken: pluginId, events: [], schedules: (s) => s.create({ name: "fetch", everyMs: 3_600_000, nextRunAt: new Date(Date.now() + 3_600_000) }) });
    expect((await again(plugin.id)).status(), "one that is off").toBe(400);
    await db.Plugin.where({ id: pluginId }).updateFirst({ enabled: true });
    expect((await again(plugin.id)).ok()).toBe(true);
    expect(there(await db.InventorySource.first({ id: plugin.id })).problem).toBe("");
    expect(await db.rows(sql`DELETE FROM "Job" WHERE type = 'plugin' AND payload->>'pluginId' = ${pluginId} RETURNING id`, { id: "text" })).toHaveLength(1);
  } finally {
    await db.Plugin.where({ id: pluginId }).deleteAndCount();
  }

  // Who only reads sees how it goes, and can't change it, or answer suggestions, or merge.
  const reads = await reader(playwright, baseURL!);
  const seen = await reads.get(`/api/inventory/sources?customer=${customer}`);
  expect(seen.ok(), await seen.text()).toBe(true);
  expect((await reads.post(`/api/inventory/sources/${scan.id}/state`, { data: { state: "active" } })).status()).toBe(403);
  expect((await reads.get(`/api/inventory/review?customer=${customer}`)).status()).toBe(403);
  expect(await state()).toBe("disconnected");
});

test("two assets become one and two again, and a value goes back to what it was", async ({ page, playwright, baseURL }) => {
  const [portal, other] = await says(scan, 9, { type: "ip", value: PORTAL, hostname: "portal-01", environment: "Staging", services: [{ port: 443, name: "https" }] }, { type: "ip", value: DATABASE, hostname: "portal-02", services: [{ port: 443, name: "https" }, { port: 5432, name: "postgresql" }] });
  await takeIn(db, { source: await byHand(db), customerId: customer, assets: [{ type: "ip", value: PORTAL, environment: "Production" }], held: true });
  await page.goto(`/inventory/${portal}`);
  await hydrated(page);

  // Who says what about the environment, and the value of the scan instead.
  const more = page.getByRole("button", { name: "More actions", exact: true }).last();
  await more.click();
  await page.getByRole("menuitem", { name: "All details" }).click();
  await page.getByRole("button", { name: /Set by hand: see what each source says about Environment/ }).click();
  const says_ = page.getByRole("dialog").filter({ hasText: "Counts, because somebody set it by hand" });
  await expect(says_).toContainText("Staging");
  await says_.getByRole("button", { name: `Use this: what Scan ${mark} says` }).click();
  await expect.poll(async () => there(await db.InventoryAsset.first({ id: portal })).environment).toBe("Staging");
  await expect(says_).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await more.click();
  await page.getByRole("menuitem", { name: "Merge with another asset…" }).click();
  const merge = page.getByRole("dialog", { name: "Merge with another asset" });
  await merge.getByRole("combobox", { name: "Find an asset" }).fill("portal-02");
  await merge.getByRole("option", { name: DATABASE }).click();
  await expect(merge).toContainText("1 port is on both and becomes one.");
  await expectUsable(page);
  await merge.getByRole("button", { name: "Merge", exact: true }).dblclick();
  await expect(merge).toHaveCount(0);
  expect(there(await db.InventoryAsset.first({ id: other })).mergedIntoId).toBe(portal);
  expect(await db.InventoryMerge.where({ keptId: portal }).all()).toHaveLength(1);

  // An old link leads to the one it became. For somebody who may not see any of it, neither is there.
  await page.goto(`/inventory/${other}?tab=history`);
  await expect(page).toHaveURL(new RegExp(`/inventory/${portal}`));
  await page.goto(`/inventory/${portal}?tab=history`);
  await hydrated(page);
  const [reads, owner] = await Promise.all([reader(playwright, baseURL!), apiAs(playwright, baseURL!, "owner")]);
  contexts.push(owner);
  expect((await owner.get(`/api/inventory/assets/${other}`)).ok()).toBe(false);
  expect((await reads.get(`/api/inventory/assets/${portal}/merge?with=${other}`)).status()).toBe(403);
  await expect(page.getByText("Merged into this one")).toBeVisible();
  await expectUsable(page);
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: `Undo merge: ${DATABASE}` }).click();
  const undo = page.getByRole("dialog", { name: `Undo the merge with ${DATABASE}?` });
  await undo.getByRole("button", { name: "Undo merge" }).click();
  await expect(page.getByText("Merged into this one")).toHaveCount(0);
  expect(there(await db.InventoryAsset.first({ id: other })).mergedIntoId).toBeNull();
  expect(await db.InventoryService.where({ assetId: other }).all()).toHaveLength(2);
  expect(await db.InventoryService.where({ assetId: portal }).all()).toHaveLength(1);

  // One port was another machine all along.
  await more.click();
  await page.getByRole("menuitem", { name: "Separate…" }).click();
  const separate = page.getByRole("dialog", { name: `What belongs to another machine than ${PORTAL}?` });
  await separate.getByText("443/tcp").click();
  await separate.getByRole("textbox", { name: "IP address" }).fill("10.42.16.60");
  await expectUsable(page);
  await separate.getByRole("button", { name: "Move 1" }).dblclick();
  await expect(separate).toHaveCount(0);
  const third = there(await db.InventoryAsset.where({ customerId: customer, key: "10.42.16.60" }).first());
  expect(await db.InventoryService.where({ assetId: third.id }).all()).toHaveLength(1);
  expect(await db.InventoryService.where({ assetId: portal }).all()).toHaveLength(0);

  // Back to a value from before.
  await page.getByRole("button", { name: /Environment changed from Production to Staging/ }).click();
  await page.getByRole("button", { name: "Go back to this value" }).click();
  await expect.poll(async () => there(await db.InventoryAsset.first({ id: portal })).environment).toBe("Production");
});

test("the search in the menu finds assets by address and hostname, for those who may see them", async ({ page, playwright, baseURL }) => {
  const [portal] = await says(scan, 1, { type: "ip", value: PORTAL, hostname: `portal-${mark}` });
  const owner = await apiAs(playwright, baseURL!, "owner");
  contexts.push(owner);
  const found = async (api: APIRequestContext, q: string) => ((await (await api.get("/api/search", { params: { q } })).json()) as { assets: { id: string }[] }).assets.map((a) => a.id);
  expect(await found(admin, `portal-${mark}`)).toEqual([portal]);
  expect(await found(admin, `PORTAL-${mark}`)).toEqual([portal]);
  expect(await found(admin, "portal_" + mark)).toEqual([]);
  expect(await found(owner, `portal-${mark}`)).toEqual([]);
  await page.goto("/");
  await hydrated(page);
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search or type a command…").fill(`portal-${mark}`);
  await page.getByRole("option", { name: new RegExp(`${PORTAL} portal-${mark}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/${portal}`));
});
