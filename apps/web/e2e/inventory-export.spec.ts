import { readFile } from "node:fs/promises";
import type { APIRequestContext, Download, Page } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { byHand, takeIn } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// Assets as files, from the page of one, from those that are ticked, and from all that a list shows. What is in each file and
// who sees what of it is in apps/web/test/inventory-export.test.ts. Each test has a customer of its own.

/** What the tests made, to take away again also when one of them fails: the last one first. */
const made: string[] = [];
test.afterAll(async ({ playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  for (const path of made.reverse()) {
    if (path.startsWith("users/")) await db.User.where({ id: path.slice(6) }).deleteAndCount();
    else expect((await admin.delete(`/api/${path}`)).ok(), path).toBe(true);
  }
  await closeDb();
});
async function make(admin: APIRequestContext, what: "customers" | "roles" | "users", data: object): Promise<string> {
  const r = await admin.post(`/api/${what}`, { data });
  expect(r.ok(), await r.text()).toBe(true);
  const { id } = (await r.json()) as { id: string };
  made.push(`${what}/${id}`);
  return id;
}

const PORTAL = "10.42.16.24";
/** More than a page: 60 addresses, two of them with open ports and one of those with a website. */
async function aster(admin: APIRequestContext) {
  const m = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  const id = await make(admin, "customers", { name: `Aster ${m}`, key: `A${m.slice(-6)}`.toUpperCase() });
  const { results } = await takeIn(db, {
    source: await byHand(db), customerId: id, byId: null, held: true,
    assets: [
      { type: "ip", value: PORTAL, hostname: "portal-01.aster.example", tags: ["Web"], services: [{ port: 22, name: "ssh" }, { port: 443, name: "https", tls: true, endpoints: [{ host: "portal.aster.example" }] }] },
      { type: "ip", value: "10.42.16.25", tags: ["Web"], services: [{ port: 5432, name: "postgresql" }] },
      ...Array.from({ length: 58 }, (_, i) => ({ type: "ip" as const, value: `10.42.17.${i + 1}` })),
    ],
  });
  return { id, m, name: `Aster ${m}`, portal: results[0]!.assetId! };
}
const read = async (d: Download) => ({ name: d.suggestedFilename(), text: await readFile(await d.path(), "utf8") });
/** Chooses it in the menu of this button, and waits for the file. */
async function choose(page: Page, button: ReturnType<Page["getByRole"]>, item: string | RegExp) {
  await button.click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: item }).click()]);
  return read(file);
}
const said = (customer: string, action: string) => db.ActivityEvent.where({ action }).orderBy((a) => a.createdAt.desc()).limit(50).all().then((all) => all.map((a) => a.metadata as Record<string, unknown>).filter((a) => a.name === customer || a.customer === customer));
const inFilters = (page: Page) => page.getByRole("search", { name: "Search and filters" }).getByRole("button", { name: "Export" });
const box = (page: Page, name: string) => page.locator("label").filter({ has: page.getByRole("checkbox", { name, exact: true }), visible: true });

test("an asset can be looked at as JSON, copied, and downloaded", async ({ page, playwright, baseURL, context }) => {
  const c = await aster(await apiAs(playwright, baseURL!, "admin"));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/inventory/${c.portal}`);
  const more = page.getByRole("button", { name: "More actions" });
  await more.click();
  await page.getByRole("menuitem", { name: "View as JSON" }).click();
  const dialog = page.getByRole("dialog", { name: `${PORTAL} as JSON` });
  const code = dialog.getByLabel(`${PORTAL} as JSON`);
  await expect(code).toContainText('"format": "flawtrail.inventory/1"');
  await expect(code).toContainText(`"value": "${PORTAL}"`);
  // Its words have colours of their own.
  await expect.poll(() => code.locator("span").evaluateAll((all) => new Set(all.map((s) => getComputedStyle(s).color)).size)).toBeGreaterThan(1);
  await expectUsable(page, "an asset as JSON");
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "Copy" }).click();
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.assets[0]).toMatchObject({ type: "ip", value: PORTAL, hostname: "portal-01.aster.example" });
  expect(await said(c.name, "exported_asset")).toEqual([]);

  const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Download" }).click()]);
  const { name, text } = await read(file);
  expect(name).toBe(`${PORTAL}.json`);
  expect(JSON.parse(text).assets).toEqual(copied.assets);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();

  const csv = await choose(page, more, "Download as CSV");
  expect(csv.name).toBe(`${PORTAL}.csv`);
  expect(csv.text).toContain("portal-01.aster.example");
  expect(await said(c.name, "exported_asset")).toMatchObject([{ name: PORTAL, customer: c.name, format: "csv" }, { name: PORTAL, customer: c.name, format: "json" }]);
});

test("those that are ticked, all that are found, and the whole list each come as a file", async ({ page, playwright, baseURL }) => {
  const c = await aster(await apiAs(playwright, baseURL!, "admin"));
  await page.goto(`/inventory?customer=${c.id}&sort=address`);
  await box(page, `Select ${PORTAL}`).click();
  await box(page, "Select 10.42.17.1").click();
  const bar = page.getByRole("status").filter({ hasText: "selected" });
  await expect(bar).toContainText("2 selected");
  const two = await choose(page, bar.getByRole("button", { name: "Export" }), /^IP addresses/);
  expect(two.name).toMatch(/-addresses-\d{4}-\d\d-\d\d\.txt$/);
  expect(two.text).toBe(`${PORTAL}\n10.42.17.1\n`);
  // One of them has no open port, and that is said.
  expect((await choose(page, bar.getByRole("button", { name: "Export" }), /^Addresses with ports/)).text).toBe(`${PORTAL}:22\n${PORTAL}:443\n`);
  await expect(page.getByText("1 asset isn't in the file")).toBeVisible();

  await box(page, "Select all on this page").click();
  await page.getByRole("button", { name: "Select all 60" }).click();
  await expect(bar).toContainText("All 60 are selected");
  expect((await choose(page, bar.getByRole("button", { name: "Export" }), /^IP addresses/)).text.trim().split("\n")).toHaveLength(60);
  await bar.getByRole("button", { name: "Clear selection" }).click();

  // Nothing is ticked: it is what the filters find.
  await expect(bar).toHaveCount(0);
  const table = await choose(page, inFilters(page), /^Spreadsheet/);
  expect(table.text.trim().split("\r\n")).toHaveLength(61);
  await page.goto(`/inventory?customer=${c.id}&tag=Web`);
  const json = JSON.parse((await choose(page, inFilters(page), /^JSON/)).text) as { assets: { value: string }[] };
  expect(json.assets.map((a) => a.value)).toEqual([PORTAL, "10.42.16.25"]);
  expect((await choose(page, inFilters(page), /^Web addresses/)).text).toBe("https://portal.aster.example\n");
  expect((await said(c.name, "exported_assets"))[0]).toMatchObject({ name: c.name, format: "web", count: 1, leftOut: 1, filters: "kind: hosts; tag: Web" });

  // Without a website there is no file, and the page says why.
  await page.goto(`/inventory?customer=${c.id}&q=10.42.17.0/24`);
  await inFilters(page).click();
  await expectUsable(page, "the menu with formats");
  await expectNoHorizontalOverflow(page);
  await page.getByRole("menuitem", { name: /^Web addresses/ }).click();
  await expect(page.getByText("No website is known on any of these assets.")).toBeVisible();
});

test("only those who may export have it, also when they may change nothing", async ({ browser, page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await aster(admin);
  const { password } = seedAdmin();
  const as = async (who: string, permissions: string[]) => {
    const email = `${who.toLowerCase()}-${c.m}@export.example`;
    const roleId = await make(admin, "roles", { name: `${who} ${c.m}`, permissions });
    await make(admin, "users", { email, name: who, roleId, password });
    const context = await browser.newContext({ baseURL, storageState: undefined, viewport: page.viewportSize(), isMobile: isMobile(page), hasTouch: isMobile(page), extraHTTPHeaders: { origin: baseURL! } });
    const r = await context.request.post("/api/auth/login", { data: { email, password } });
    expect(r.ok(), await r.text()).toBe(true);
    const own = await context.newPage();
    return { context, page: own, go: async (to: string) => (await own.goto(to), await hydrated(own)) };
  };
  const reader = await as("Reader", ["inventory.view_all"]);
  await reader.go(`/inventory?customer=${c.id}&tag=Web`);
  await expect(reader.page.getByText(PORTAL, { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(reader.page.getByRole("button", { name: "Export" })).toHaveCount(0);
  await expect(reader.page.getByRole("checkbox")).toHaveCount(0);
  await reader.go(`/inventory/${c.portal}`);
  await reader.page.getByRole("button", { name: "More actions" }).click();
  await expect(reader.page.getByRole("menuitem", { name: "All details" })).toBeVisible();
  await expect(reader.page.getByRole("menuitem", { name: /JSON|CSV/ })).toHaveCount(0);
  const { request } = reader.context;
  for (const path of [`/api/inventory/export?customer=${c.id}&format=csv`, `/api/inventory/export/count?customer=${c.id}&format=csv`, `/api/inventory/assets/${c.portal}/json`]) expect((await request.get(path)).status(), path).toBe(403);
  expect((await request.post("/api/inventory/export", { data: { ids: [c.portal], format: "csv" } })).status()).toBe(403);
  await reader.context.close();

  const taker = await as("Taker", ["inventory.view_all", "inventory.export"]);
  await taker.go(`/inventory?customer=${c.id}&tag=Web`);
  await box(taker.page, `Select ${PORTAL}`).click();
  const bar = taker.page.getByRole("status").filter({ hasText: "selected" });
  await expect(bar.getByRole("button")).toHaveText(["Export", "Clear selection"]);
  expect((await choose(taker.page, bar.getByRole("button", { name: "Export" }), /^Host names/)).text).toContain("portal-01.aster.example\n");
  await taker.context.close();
});
