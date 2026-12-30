import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, db, json } from "@flawtrail/db";
import { BULK_JOB, approve, assetFields, byHand, liveOf, takeIn } from "@flawtrail/db/inventory";
import { runInventoryBulk } from "../../worker/src/inventory-bulk";
import { expectUsable } from "./accessible";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs, goInApp } from "./helpers";
import { paint } from "./picture-helpers";

// The list of assets and what stands beside it: each row beside it opens as many as it says, filters take any name, several
// are chosen at once, and everything is of the customer whose asset is open. Each test has a customer of its own.
// What the server counts and finds is in apps/web/test/inventory-lists.test.ts.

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

const mark = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const send = async <T = { id: string }>(api: APIRequestContext, method: "post" | "patch" | "put" | "get", path: string, data?: unknown) => {
  const r = await api[method](path, data === undefined ? {} : { data });
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  const body = await r.json();
  const list = method === "post" && /^\/api\/(customers|engagements|systems|roles|users)$/.exec(path)?.[1];
  if (list) made.push(`${list}/${body.id}`);
  return body as T;
};
async function customer(admin: APIRequestContext, called = "Aster") {
  const m = mark();
  const { id } = await send(admin, "post", "/api/customers", { name: `${called} ${m}`, key: `${called[0]}${m.slice(-6)}`.toUpperCase() });
  return { id, m, name: `${called} ${m}` };
}
type Assets = Parameters<typeof takeIn>[1]["assets"];
const add = async (customerId: string, assets: Assets) => (await takeIn(db, { source: await byHand(db), customerId, assets, byId: null, held: true })).results.map((r) => r.assetId!);
const ip = (value: string, more: object = {}) => ({ type: "ip" as const, value, ...more });

/** The list of networks and domains: beside the page, or behind its button on a phone. */
const side = async (page: Page) => {
  if (!isMobile(page)) return page.getByRole("navigation", { name: "Parts of the inventory" });
  const sheet = page.getByRole("dialog", { name: "Networks and domains" });
  if (!(await sheet.isVisible())) await page.getByRole("button", { name: "Networks and domains" }).click();
  await expect(sheet).toBeVisible();
  return sheet;
};
/** On a phone it lies over the page, and takes a moment to go. */
const shut = async (page: Page) => {
  if (!isMobile(page)) return;
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const total = (page: Page) => page.locator("main footer p.tabular-nums");
/** The box itself lies hidden under what is drawn. A person presses what is drawn. */
const box = (page: Page, name: string) => page.locator("label").filter({ has: page.getByRole("checkbox", { name, exact: true }), visible: true });

test("a row beside the list opens as many as it says, and says when there are more", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const aws = { hosting: { provider: "aws", region: "eu-north-1" } };
  await add(c.id, [
    { type: "network", value: "10.42.16.0/24", network: "Office" }, ip("10.42.16.24", { network: "Office" }), ip("10.42.16.25", { network: "Office", ...aws }), ip("10.42.99.7", { network: "Office" }), { type: "host", value: "backup-01", network: "Office" },
    ip("10.42.16.24", { network: "Lab" }),
    { type: "network", value: "198.51.100.0/28" }, ip("198.51.100.3", aws), ip("203.0.113.1", aws), ip("203.0.113.2", { hosting: { provider: "aws", region: "eu-west-1" } }), ip("203.0.113.3"),
    ...Array.from({ length: 502 }, (_, i) => ({ type: "domain" as const, value: `aster-${String(i).padStart(3, "0")}.example` })),
  ]);
  await page.goto(`/inventory?customer=${c.id}`);
  // The /16 has what is in the /24 under it as well, so the /24 stands under it and not beside it.
  await expect((await side(page)).getByRole("link", { name: /^10\.42\.16\.0\/24/ })).toHaveCount(0);
  for (const [row, count] of [[/^Office/, 4], [/^10\.42\.0\.0\/16 \d*3$/, 3], [/^198\.51\.100\.0\/28/, 1], [/^Amazon AWS/, 2], [/^eu-north-1/, 1], [/^Provider unknown/, 1]] as const) {
    const link = (await side(page)).getByRole("link", { name: row }).first();
    await expect(link).toContainText(new RegExp(`${count}$`));
    await link.click();
    // On a phone it goes away by itself.
    if (isMobile(page)) await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(total(page), String(row)).toHaveText(new RegExp(`of ${count} hosts?$`));
    await expect((await side(page)).locator("a[aria-current=page]")).toHaveCount(1);
    await shut(page);
  }

  // An address that somebody comes straight to has the same row chosen beside it.
  const own = (await db.InventoryAsset.where({ customerId: c.id, key: "198.51.100.3" }).select("id").first())!.id;
  await page.goto(`/inventory/${own}`);
  await expect((await side(page)).locator("a[aria-current=page]")).toHaveText(/^198\.51\.100\.0\/28/);
  await shut(page);

  // 502 domains: eight at first, then the 500 that fit here, and then the way to the rest.
  const beside = await side(page);
  await beside.getByRole("button", { name: "494 more" }).click();
  await beside.getByRole("link", { name: "2 more" }).click();
  await expect(total(page)).toHaveText(/of 502 domains$/);
  await expectNoHorizontalOverflow(page);
});

test("a filter finds names with a comma in them, and so does a saved view", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  await add(c.id, [ip("10.42.16.24", { owner: { person: "Nordmann, Ola" }, tags: ["one, two"] }), ip("10.42.16.25", { owner: { person: "Kari Lund" }, tags: ["one"] })]);
  const row = (key: string) => page.locator("main").getByRole("link", { name: new RegExp(`^${key.replaceAll(".", "\\.")}(?!/)`) }).filter({ visible: true });
  await page.goto(`/inventory?customer=${c.id}`);
  // The filter stands above the list, whose columns can have the same name.
  await page.locator("main").getByRole("button", { name: "Owner", exact: true }).first().click();
  await box(page, "Nordmann, Ola").click();
  await page.keyboard.press("Escape");
  await expect(row("10.42.16.24")).toHaveCount(1);
  await expect(row("10.42.16.25")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Owner is Nordmann, Ola$/ })).toBeVisible();
  // The address of the page can be sent to somebody.
  await page.reload();
  await expect(row("10.42.16.24")).toHaveCount(1);
  await expect(row("10.42.16.25")).toHaveCount(0);

  await page.getByRole("button", { name: "Save view" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name" }).fill(`Ola ${c.m}`);
  await dialog.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Ola ${c.m}` })).toBeVisible();
  await expect((await side(page)).getByRole("link", { name: new RegExp(`^Ola ${c.m}`) })).toHaveText(/1$/);

  // From the tab with the tags.
  await page.goto(`/inventory?customer=${c.id}&tab=tags`);
  await page.locator("main").getByRole("link", { name: "one, two", exact: true }).click();
  await expect(row("10.42.16.24")).toHaveCount(1);
  await expect(row("10.42.16.25")).toHaveCount(0);
});

test("somebody who adds an asset says which internal network it is in, when there are several", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  await add(c.id, [ip("10.42.16.24", { network: "Office" }), ip("10.42.16.24", { network: "Lab" })]);
  await page.goto(`/inventory?customer=${c.id}`);
  const sheet = page.getByRole("dialog", { name: "Add an asset" });
  const start = async () => {
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("menuitem", { name: "Add an asset" }).click();
    await expect(sheet).toBeVisible();
  };
  await start();
  const network = sheet.getByRole("combobox", { name: "Internal network" });
  await expect(network).toBeVisible();
  await sheet.getByRole("textbox", { name: "IP address" }).fill("10.42.16.30");
  // From the end of a long form it comes into sight again. Nothing is sent before it is said.
  await sheet.getByRole("textbox", { name: "Tags" }).fill("Web");
  await expect(network).not.toBeInViewport();
  await sheet.getByRole("button", { name: "Add an asset" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Choose a network");
  await expect(sheet.getByRole("alert")).toBeInViewport();
  await expect(network).toBeFocused();
  await expect(network).toHaveAttribute("aria-invalid", "true");
  await expectUsable(page, "the form that asks for a network");
  await network.click();
  await page.getByRole("option", { name: "Lab" }).click();
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Add an asset" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("10.42.16.30");
  const made = await db.InventoryAsset.where({ customerId: c.id, key: "10.42.16.30" }).include("space", (s) => s.select("name")).all();
  expect(made.map((a) => a.space!.name)).toEqual(["Lab"]);

  // An address on the internet is the same one everywhere, and so is a domain.
  await page.goto(`/inventory?customer=${c.id}`);
  await start();
  const address = sheet.getByRole("textbox", { name: "IP address" });
  for (const [value, asks] of [["203.0.113.7", 0], ["192.168.1.4", 1]] as const) {
    await address.fill(value);
    await expect(network).toHaveCount(asks);
  }
  await sheet.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Domain", exact: true }).click();
  await expect(network).toHaveCount(0);
  await page.keyboard.press("Escape");

  // In a network, that one is meant.
  const lab = made[0]!.spaceId;
  await page.goto(`/inventory?customer=${c.id}&space=${lab}`);
  await start();
  await expect(sheet.getByRole("textbox", { name: "IP address" })).toBeVisible();
  await expect(network).toHaveCount(0);
  await sheet.getByRole("textbox", { name: "IP address" }).fill("10.42.16.31");
  await sheet.getByRole("button", { name: "Add an asset" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("10.42.16.31");
  expect((await db.InventoryAsset.where({ customerId: c.id, key: "10.42.16.31" }).first())!.spaceId).toBe(lab);
});

test("an address is never cut, and a small laptop has a table too", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const long = "2001:db8:85a3:8d3:1319:8a2e:370:7348";
  await add(c.id, [ip("198.51.100.143"), ip("203.0.113.254", { hostname: "staging.portal.eu-north-1.aster.example" }), { type: "domain", value: "staging.portal.eu-north-1.aster.example" }]);
  const link = (name: string) => page.locator("main").getByRole("link", { name, exact: true }).filter({ visible: true });
  /** All of its text is inside what is drawn, on so many lines. */
  const lines = (name: string) => link(name).evaluate((a) => (a.scrollWidth <= a.clientWidth + 1 ? Math.round(a.clientHeight / 16) : 0));
  for (const width of isMobile(page) ? [390] : [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/inventory?customer=${c.id}`);
    await hydrated(page);
    if (isMobile(page)) await expect(page.getByText("198.51.100.143", { exact: true }).filter({ visible: true })).toBeVisible();
    else for (const address of ["198.51.100.143", "203.0.113.254"]) expect(await lines(address), `${address} at ${width}`).toBe(1);
    await expectNoHorizontalOverflow(page);
  }
  await add(c.id, [ip(long)]);
  await page.reload();
  await hydrated(page);
  if (isMobile(page)) return void (await expect(page.getByText(long, { exact: true }).filter({ visible: true })).toBeVisible());
  expect(await lines(long)).toBeGreaterThan(0);
  await page.goto(`/inventory?customer=${c.id}&tab=domains`);
  await hydrated(page);
  expect(await lines("staging.portal.eu-north-1.aster.example")).toBeGreaterThan(0);
});

test("every heading puts the list in its order, and none of them is cut by the arrow", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "a phone has cards, without headings");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const [, pictured] = await add(c.id, [ip("198.51.100.10"), ip("198.51.100.11"), ip("198.51.100.12", { services: [{ port: 22 }, { port: 443 }] })]);
  const file = await paint(page, 640, 400);
  const sent = await admin.post(`/api/inventory/assets/${pictured}/images`, { multipart: { file: { name: "shot.png", mimeType: "image/png", buffer: file }, about: "{}" } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const columns = ["screenshot", "ports", "os", "country", "asn", "region", "system", "provider", "environment", "exposure", "owner", "lastSeen", "firstSeen"];
  await page.context().addCookies([{ name: "sk-inventory-columns", value: encodeURIComponent(JSON.stringify({ hosts: columns })), url: baseURL! }]);
  await page.goto(`/inventory?customer=${c.id}`);
  await hydrated(page);
  const first = page.locator("main tbody tr").first();
  const headings = page.locator("main thead").getByRole("columnheader").filter({ has: page.getByRole("button") });
  await expect(headings).toHaveCount(columns.length + 1);
  for (const heading of await headings.all()) {
    const button = heading.getByRole("button");
    await button.click();
    await expect(heading).toHaveAttribute("aria-sort", /ascending|descending/);
    expect(await button.locator("span").evaluate((s) => s.scrollWidth - s.clientWidth), (await button.textContent())!).toBe(0);
  }
  await page.getByRole("button", { name: "Screenshot", exact: true }).click();
  await expect(first).toContainText("198.51.100.11");
  await page.getByRole("button", { name: "Open ports", exact: true }).click();
  await expect(first).toContainText("198.51.100.12");
});

test("Shift chooses everything from one row to another, also after the order has changed", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  await add(c.id, Array.from({ length: 6 }, (_, i) => ip(`10.42.16.${i + 1}`)));
  await page.goto(`/inventory?customer=${c.id}&sort=address`);
  const pick = (n: number, modifiers: "Shift"[] = []) => box(page, `Select 10.42.16.${n}`).click({ modifiers });
  const chosen = () => page.locator("main").getByRole("checkbox", { name: /^Select 10\./, checked: true }).evaluateAll((all) => [...new Set(all.map((e) => e.getAttribute("aria-label")!.replace(/^.*\./, "")))].sort().join());
  await pick(2);
  await pick(5, ["Shift"]);
  await expect.poll(chosen).toBe("2,3,4,5");
  // Nothing on the page is marked as text, or the next press would be about that.
  expect(await page.evaluate(() => window.getSelection()!.toString())).toBe("");
  await expect(page.getByRole("status").filter({ hasText: "4 selected" })).toBeVisible();
  await pick(4);
  await pick(3, ["Shift"]);
  await expect.poll(chosen).toBe("2,5");

  // The other way round, and the choice starts anew: with Shift, the first one is this one alone.
  await goInApp(page, `/inventory?customer=${c.id}&sort=address&dir=desc`);
  await expect(page.locator("main").getByRole("link", { name: /^10\.42\.16\.\d(?!\/)/ }).filter({ visible: true }).first()).toHaveText(/^10\.42\.16\.6/);
  await pick(6, ["Shift"]);
  await expect.poll(chosen).toBe("6");
  await pick(4, ["Shift"]);
  await expect.poll(chosen).toBe("4,5,6");
});

test("the box for all targets goes on and off, and updates from two assets are accepted together", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const [first, second] = ["10.42.16.24", "10.42.16.25", "10.42.16.26"];
  const tell = (assets: Assets) => add(c.id, assets);
  await tell([first!, second!, "10.42.16.26"].map((value) => ip(value, { environment: "Test", os: "Linux" })));
  const engagement = (await send(admin, "post", "/api/engagements", { title: `Portal ${c.m}`, customerId: c.id, type: "web_app" })).id;
  await send(admin, "put", `/api/engagements/${engagement}/scope`, { items: [first, second, "10.42.16.26"].map((value) => ({ kind: "host", value })) });
  const person = (await db.User.where({ email: seedAdmin().email }).select("id").first())!.id;
  const taken = async (key: string, field: string) => {
    const asset = (await db.InventoryAsset.where({ customerId: c.id, key }).first())!;
    const live = (await liveOf(db, [asset], new Map((await assetFields(db)).map((f) => [f.key, f])))).get(asset.id)!.filter((l) => l.field === field);
    await approve(db, { engagementId: engagement, target: `host ${first}`, asset, live, byId: person });
  };
  // The first target has its environment from its own asset, and its system from another one.
  await taken(first!, "environment");
  await taken(second!, "os");
  await tell([ip(first!, { environment: "Production" }), ip(second!, { os: "Ubuntu" })]);

  await page.goto(`/engagements/${engagement}/scope`);
  await page.getByRole("button", { name: "Enrich from inventory" }).click();
  const dialog = page.getByRole("dialog", { name: "Enrich from the asset inventory" });
  const forAll = dialog.getByRole("group", { name: "For all targets" });
  const all = forAll.getByRole("checkbox", { name: "Environment" });
  const press = () => forAll.locator("label").filter({ hasText: "Environment" }).click();
  const enrich = (n: number) => dialog.getByRole("button", { name: n ? `Enrich ${n} target${n > 1 ? "s" : ""}` : "Enrich targets" });
  // What stands in the first one already is for somebody to choose there.
  await expect(all).toBeChecked();
  await expect(enrich(2)).toBeEnabled();
  await press();
  await expect(all).not.toBeChecked();
  await expect(enrich(0)).toBeDisabled();
  await press();
  await expect(all).toBeChecked();
  await expect(enrich(2)).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Show updates" }).click();
  const sheet = page.getByRole("dialog", { name: "From the asset inventory" });
  await expect(sheet).toContainText("2 updates");
  await sheet.getByRole("button", { name: "Accept all" }).click();
  await expect(page.getByText("Updated from the inventory")).toBeVisible();
  await expect(sheet.getByText("Update available")).toHaveCount(0);
  await expect(sheet).toContainText("Production");
  await expect(sheet).toContainText("Ubuntu");
});

test("everything beside an asset is of the customer that has it", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const [a, b] = [await customer(admin), await customer(admin, "Orbit")];
  await add(a.id, [{ type: "network", value: "10.42.16.0/24" }, ip("10.42.16.24")]);
  await add(b.id, [{ type: "network", value: "10.77.1.0/24" }, ip("10.77.1.5", { hostname: `pick-${b.m}` })]);
  const whose = async () => (await side(page)).getByRole("button", { name: /^Customer:/ });
  await page.goto(`/inventory?customer=${a.id}`);
  await page.locator("main").getByRole("link", { name: /^10\.42\.16\.24/ }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("10.42.16.24");
  await expect(await whose()).toContainText(a.name);
  await shut(page);

  // To an asset of the other one with a search, as from anywhere in the app.
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").last().fill(`pick-${b.m}`);
  await page.getByRole("option", { name: /10\.77\.1\.5/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("10.77.1.5");
  await expect(await whose()).toContainText(b.name);
  const beside = await side(page);
  await expect(beside.getByRole("link", { name: /^10\.42\.16\.0\/24/ })).toHaveCount(0);
  await expect(beside.getByRole("link", { name: /^10\.77\.1\.0\/24/ })).toHaveAttribute("aria-current", "page");
  expect(await beside.getByRole("link").evaluateAll((links) => [...new Set(links.map((l) => new URL((l as HTMLAnchorElement).href).searchParams.get("customer")))])).toEqual([b.id]);
  await shut(page);
  await expect(page.getByRole("link", { name: "Hosts in 10.77.1.0/24" })).toBeVisible();

  // Merging looks among the assets of this customer.
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Merge with another asset…" }).click();
  const merge = page.getByRole("dialog", { name: "Merge with another asset" });
  await merge.getByRole("combobox", { name: "Find an asset" }).fill("10.");
  await expect(merge.getByRole("option", { name: /10\.77\.1\.0/ }).or(merge.getByText(/No |Nothing /)).first()).toBeVisible();
  await expect(merge.getByRole("option", { name: /10\.42\./ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(merge).toHaveCount(0);

  // And Back is the first one again, with its list as it was.
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("10.42.16.24");
  await expect(await whose()).toContainText(a.name);
  await shut(page);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: a.name })).toBeVisible();
  await expect(total(page)).toHaveText(/of 1 host$/);
});

test("only who sees the whole inventory is offered to add to it", async ({ browser, page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const { password } = seedAdmin();
  const role = await send(admin, "post", "/api/roles", { name: `Part of it ${c.m}`, permissions: ["inventory.view", "inventory.edit"] });
  const email = `part.${c.m}@nordlys.example`;
  const { id } = await send(admin, "post", "/api/users", { email, name: `Part ${c.m}`, roleId: role.id, password });
  const system = await send(admin, "post", "/api/systems", { name: `Portal ${c.m}`, key: `P${c.m.slice(-6)}`.toUpperCase(), customerId: c.id });
  await db.SystemOwner.create({ systemId: system.id, userId: id });
  await add(c.id, [ip("10.42.16.24"), ip("10.42.16.25")]);
  await db.InventoryAsset.where({ customerId: c.id, key: "10.42.16.24" }).updateAndCount({ systemId: system.id });

  const context = await browser.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, viewport: page.viewportSize() });
  expect((await context.request.post("/api/auth/login", { data: { email, password }, headers: { origin: baseURL! } })).ok()).toBe(true);
  const theirs = await context.newPage();
  const visit = async (path: string) => void (await theirs.goto(path), await hydrated(theirs));
  await visit(`/inventory?customer=${c.id}`);
  // They see their own and can change it.
  await expect(total(theirs)).toHaveText(/of 1 host$/);
  await expect(box(theirs, "Select 10.42.16.24")).toHaveCount(1);
  await expect(theirs.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await visit(`/inventory/import?customer=${c.id}`);
  await expect(theirs.locator("main input[type=file]")).toHaveCount(0);
  await expect(theirs.locator("main").getByText(/role/)).toBeVisible();
  // Somebody who sees everything and changes nothing isn't asked to add the first one either.
  await db.InventoryAsset.where({ customerId: c.id }).deleteAndCount();
  await send(admin, "patch", `/api/roles/${role.id}`, { permissions: ["inventory.view_all"] });
  await visit(`/inventory?customer=${c.id}`);
  await expect(theirs.getByText("Nothing here yet")).toBeVisible();
  await expect(theirs.getByText("Assets show up here when somebody imports a scan, or when an agent or a plugin reports them.")).toBeVisible();
  await expect(theirs.locator("main").getByRole("button", { name: /^(Add an asset|Import a file)$/ })).toHaveCount(0);
  await context.close();

  // An administrator is offered both.
  await page.goto(`/inventory?customer=${c.id}`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Add an asset", "Import a file"]);
  await page.keyboard.press("Escape");
});

/** Where no worker runs, this does its part, and only for this customer. */
async function asTheWorker(origin: string, customerId: string) {
  const job = (await db.Job.where({ type: BULK_JOB, status: "queued" }).all()).find((j) => (j.payload as { customerId?: string }).customerId === customerId);
  if (!job || !(await db.Job.where({ id: job.id, status: "queued" }).updateAndCount({ status: "running", attempts: 1, lockedAt: new Date(), lockedBy: "e2e" }))) return;
  const result = await runInventoryBulk(origin, job);
  await db.Job.where({ id: job.id, status: "running" }).updateAndCount({ status: "done", result: json(result), finishedAt: new Date(), lockedAt: null, lockedBy: null });
}

test("all that a list shows is changed at once, also when there are thousands", async ({ page, playwright, baseURL }) => {
  test.setTimeout(120_000);
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const MANY = 2100;
  await add(c.id, [...Array.from({ length: MANY }, (_, i) => ip(`10.42.${i >> 8}.${i & 255}`, { network: "Office" })), ip("10.50.0.1", { network: "Lab" })]);
  await page.goto(`/inventory?customer=${c.id}&q=10.42.`);
  await expect(total(page)).toContainText("2,100");
  const all = async () => {
    await box(page, "Select all on this page").click();
    await page.getByRole("button", { name: "Select all 2,100" }).click();
    await expect(page.getByText("All 2,100 are selected")).toBeVisible();
  };
  await all();
  await page.getByRole("button", { name: "Tags", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Tag 2,100 assets" });
  await dialog.getByLabel("Tags to add").fill("Reviewed");
  await expect(dialog.getByText("2,100 assets get Reviewed")).toBeVisible();
  await dialog.getByRole("button", { name: "Change tags" }).click();
  await expect(dialog).toBeHidden();
  const far = page.getByRole("progressbar", { name: "Changing the tags of 2,100 assets" });
  await expect(far.or(page.getByText("Finished. 2,100 assets changed."))).toBeVisible();
  await expect.poll(async () => (await asTheWorker(baseURL!, c.id), page.getByText("Finished. 2,100 assets changed.").count()), { timeout: 60_000 }).toBe(1);
  await expect(far).toHaveCount(0);
  if (!isMobile(page)) await expect(page.getByRole("row").filter({ hasText: "10.42." }).first()).toContainText("Reviewed");
  await expect.poll(async () => (await db.InventoryAsset.where({ customerId: c.id }).select("tags").all()).filter((a) => a.tags.includes("Reviewed")).length).toBe(MANY);

  // Archiving a whole list is asked about first.
  await all();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Archive 2,100 assets?" });
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await ask.getByRole("button", { name: "Archive" }).click();
  await expect.poll(async () => (await asTheWorker(baseURL!, c.id), db.InventoryAsset.where({ customerId: c.id, state: "active" }).select("key").all()), { timeout: 60_000 }).toEqual([{ key: "10.50.0.1" }]);
  await expect(page.getByText("10.42.0.0", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("a change that takes long says how far it is, also after coming back, and can be stopped", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  await add(c.id, [ip("10.42.0.1"), ip("10.42.0.2")]);
  const me = (await db.User.where({ email: seedAdmin().email }).select("id").first())!.id;
  // Its turn comes tomorrow, so nothing takes it before it is stopped.
  const payload = { customerId: c.id, filters: { kind: "hosts" }, change: { add: ["Reviewed"], remove: [] }, total: 90_000 };
  const { id } = await db.Job.select("id").create({ type: BULK_JOB, payload: json(payload), result: json({ done: 36_000, last: "a" }), createdById: me, runAfter: new Date(Date.now() + 86_400_000) });
  try {
    await page.goto(`/inventory?customer=${c.id}`);
    const far = page.getByRole("progressbar", { name: "Changing the tags of 90,000 assets" });
    await expect(far).toHaveAttribute("aria-valuenow", "40");
    await expect(page.getByText("36,000 of 90,000")).toBeVisible();
    await db.Job.where({ id }).updateFirst({ result: json({ done: 45_000, last: "b" }) });
    await expect(far).toHaveAttribute("aria-valuenow", "50");
    await hydrated(page);
    await expectNoHorizontalOverflow(page);
    await expectUsable(page);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByText("Stopped. 45,000 assets were changed before that.")).toBeVisible();
    await expect(far).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(far).toHaveCount(0);
  } finally {
    await db.Job.where({ id }).deleteAndCount();
  }
});
