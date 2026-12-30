import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { byHand, takeIn } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { PEOPLE, seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// The pages of the asset inventory: from a network to an address and back to the same place, what people change by hand,
// and a field with a person in it. Each test has a customer of its own, so none depends on how much example data there is.

test.afterAll(() => closeDb());

const mark = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const send = async <T = { id: string }>(api: APIRequestContext, method: "post" | "patch" | "put" | "get", path: string, data?: unknown) => {
  const r = await api[method](path, data === undefined ? {} : { data });
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
};
async function customer(admin: APIRequestContext) {
  const m = mark();
  const { id } = await send(admin, "post", "/api/customers", { name: `Aster ${m}`, key: `A${m.slice(-6)}`.toUpperCase() });
  return { id, m, name: `Aster ${m}`, away: async () => expect((await admin.delete(`/api/customers/${id}`)).ok()).toBe(true) };
}
const add = async (customerId: string, assets: Parameters<typeof takeIn>[1]["assets"]) =>
  (await takeIn(db, { source: await byHand(db), customerId, assets, byId: null, held: true })).results.map((r) => r.assetId!);
/** The list of networks and domains: beside the page, or behind its button on a phone. */
const side = async (page: Page) => {
  if (isMobile(page)) await page.getByRole("button", { name: "Networks and domains" }).click();
  return isMobile(page) ? page.getByRole("dialog") : page.locator("main, aside, nav").filter({ has: page.getByRole("heading", { name: "Saved views" }) }).last();
};
const scroller = (page: Page) => page.locator("main").evaluate((main) => [main, ...main.querySelectorAll("*")].map((e) => e.scrollTop).reduce((a, b) => Math.max(a, b), 0));

/** Presses it, and says where the list was at that moment: the press itself may move a row out from under a bar. */
async function press(page: Page, row: Locator): Promise<number> {
  await page.evaluate(() =>
    addEventListener("click", () => ((window as { at?: number }).at = Math.max(...[...document.querySelectorAll("main, main *")].map((e) => e.scrollTop))), { capture: true, once: true }),
  );
  await row.click();
  return page.evaluate(() => (window as { at?: number }).at!);
}

test("from a network to an address and back to the same place in the list", async ({ page, playwright, baseURL }) => {
  const phone = isMobile(page);
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  // Two pages of them.
  const hosts = Array.from({ length: 120 }, (_, i) => ({ type: "ip" as const, value: `10.42.${16 + (i % 8)}.${20 + i}`, hostname: `host-${i}.aster.internal` }));
  await add(c.id, [{ type: "network", value: "10.42.0.0/16", name: "Internal network" }, { type: "network", value: "10.42.16.0/20", name: "Data centre Oslo" }, ...hosts]);
  await page.goto("/systems");
  if (phone) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Asset inventory", exact: true }).first().click();
  await expect(page).toHaveURL(/\/inventory/);

  // Whose it is, then a part of the internal network.
  await (await side(page)).getByRole("button", { name: /^Customer:/ }).click();
  await page.getByRole("menuitemcheckbox", { name: new RegExp(`^${c.name}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name: c.name })).toBeVisible();
  await (await side(page)).getByRole("link", { name: /^10\.42\.16\.0\/20/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "10.42.16.0/20" })).toBeVisible();
  await expect(page.getByText("Data centre Oslo").and(page.locator(":visible")).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  if (!phone) {
    const menu = page.getByRole("link", { name: "Asset inventory", exact: true }).first();
    await expect(menu).toHaveAttribute("aria-current", "page");
    // At the widths that most people have, with the menu and without it: the page is still whole.
    for (const button of ["Hide sidebar", "Show sidebar"]) {
      await page.getByRole("button", { name: button }).click();
      for (const width of [1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoHorizontalOverflow(page);
        await expect(page.getByRole("heading", { level: 1, name: "10.42.16.0/20" })).toBeInViewport();
      }
    }
  } else {
    // Closing the list of networks without choosing leads back to its button.
    await side(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Networks and domains" })).toBeFocused();
  }

  // Somewhere down the list, on its second page.
  const rows = page.locator("main").getByRole("link", { name: /^10\.42\./ }).filter({ visible: true });
  const first = await rows.first().innerText();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page).toHaveURL(/page=2/);
  // The first page stays until the second one is here.
  await expect(rows.first()).not.toHaveText(first);
  const row = rows.nth(30);
  const address = (await row.innerText()).match(/10\.42\.\d+\.\d+/)![0];
  await row.click({ trial: true });
  await expect.poll(() => scroller(page)).toBeGreaterThan(200);
  let before = await press(page, row);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(address);
  await expectNoHorizontalOverflow(page);
  if (!phone) await expect((await side(page)).getByRole("link", { name: /^10\.42\.16\.0\/20/ })).toHaveAttribute("aria-current", /page|true/);

  // Looking through its tabs isn't a step each: Back leads to the list as it was.
  await page.getByRole("tab", { name: /^Screenshots/ }).click();
  await expect(page).toHaveURL(/tab=screenshots/);
  await expectUsable(page, "an address without screenshots");
  await page.getByRole("link", { name: /^Hosts in/ }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(row).toContainText(address);
  await expect.poll(async () => Math.abs((await scroller(page)) - before)).toBeLessThan(4);
  // The browser's own Back does the same.
  before = await press(page, row);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(address);
  await page.goBack();
  await expect(row).toContainText(address);
  await expect.poll(async () => Math.abs((await scroller(page)) - before)).toBeLessThan(4);
  await c.away();
});

test("assets are added, tagged, put away and deleted by hand", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const shown = (text: string | RegExp) => page.locator("main").getByText(text).filter({ visible: true });
  await page.goto(`/inventory?customer=${c.id}`);
  await expect(shown("Nothing here yet")).toBeVisible();
  await page.getByRole("button", { name: "Add an asset" }).click();
  const sheet = page.getByRole("dialog", { name: "Add an asset" });
  await sheet.getByRole("textbox", { name: "IP address" }).fill("10.42.16.24");
  await sheet.getByRole("textbox", { name: "Hostname" }).fill("portal-01.aster.internal");
  await sheet.getByRole("textbox", { name: "Tags" }).fill("Web");
  await expectUsable(page, "the form of a new asset");
  // Twice quickly makes one.
  await sheet.getByRole("button", { name: "Add an asset" }).dblclick();
  await expect(sheet).toBeHidden();
  // It opens, to fill in the rest.
  await expect(page.getByRole("heading", { level: 1 })).toContainText("10.42.16.24");
  expect(await db.InventoryAsset.where({ customerId: c.id }).select("key", "hostname", "tags").all()).toEqual(expect.arrayContaining([{ key: "10.42.16.24", hostname: "portal-01.aster.internal", tags: ["Web"] }]));

  // A tag on all of them, and what it will do before it does it.
  await add(c.id, [{ type: "ip", value: "10.42.16.25" }, { type: "ip", value: "10.42.16.26", tags: ["Production"] }]);
  await page.goto(`/inventory?customer=${c.id}`);
  // The box itself lies hidden under what is drawn. A person presses the label.
  for (const ip of ["10.42.16.24", "10.42.16.25", "10.42.16.26"]) await page.locator("label").filter({ has: page.getByRole("checkbox", { name: `Select ${ip}` }), visible: true }).click();
  await page.getByRole("status").getByRole("button", { name: "Tags" }).click();
  const tags = page.getByRole("dialog");
  await tags.getByRole("textbox", { name: "Tags to add" }).fill("Production");
  await expect(tags.getByText(/2 assets/)).toBeVisible();
  await tags.getByRole("button", { name: "Change tags" }).click();
  await expect(tags).toBeHidden();
  await expect.poll(async () => (await db.InventoryAsset.where({ customerId: c.id }).select("tags").all()).filter((a) => a.tags.includes("Production")).length).toBe(3);

  // A view of one's own keeps the filter.
  await page.goto(`/inventory?customer=${c.id}&q=10.42.16.25`);
  await page.getByRole("button", { name: "Save view" }).click();
  const view = page.getByRole("dialog");
  await view.getByRole("textbox", { name: "Name" }).fill(`Only one ${c.m}`);
  await view.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Only one ${c.m}` })).toBeVisible();
  await expect(shown("10.42.16.25")).toHaveCount(1);
  await expect(shown("10.42.16.24")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete view" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Only one ${c.m}` })).toHaveCount(0);
  await expect.poll(() => db.InventoryView.where({ name: `Only one ${c.m}` }).first()).toBeNull();

  // Put away it is still there for who looks for it. Deleted it isn't.
  await page.goto(`/inventory?customer=${c.id}`);
  await page.getByRole("link", { name: /^10\.42\.16\.25/ }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByText("Archived", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: /^Hosts in/ }).click();
  await expect(shown("10.42.16.24")).toHaveCount(1);
  await expect(shown("10.42.16.25")).toHaveCount(0);
  await page.goto(`/inventory?customer=${c.id}&state=archived`);
  await page.getByRole("link", { name: /^10\.42\.16\.25/ }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/inventory\?/);
  expect(await db.InventoryAsset.where({ customerId: c.id, key: "10.42.16.25" }).first()).toBeNull();
  await c.away();
});

test("a person in a field opens as their card, and only for those who may reach them", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const roles = (await send<{ id: string; key: string }[] | { roles: { id: string; key: string }[] }>(admin, "get", "/api/roles"));
  const contactRole = (Array.isArray(roles) ? roles : roles.roles).find((r) => r.key === "customer")!;
  const name = `Ingrid Lund ${c.m}`;
  const email = `ingrid.${c.m}@aster.example`;
  const ingrid = await send(admin, "post", "/api/users", { email, name, title: "Senior engineer, Platform", phone: "+47 00 00 00 24", roleId: contactRole.id, customerId: c.id });
  const label = `Technical contact ${c.m}`;
  const key = `technical_contact_${c.m}`;
  const field = await send(admin, "post", "/api/inventory/settings/fields", { key, label, type: "person", multiple: true, appliesTo: ["ip"] });
  const [portal] = await add(c.id, [{ type: "ip", value: "10.42.16.24", hostname: "portal-01.aster.internal" }]);

  await page.goto(`/inventory/${portal}`);
  await page.getByRole("button", { name: "Edit" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("group", { name: label }).or(sheet.getByLabel(label)).getByRole("textbox").or(sheet.getByRole("combobox", { name: label })).first().fill(name);
  await page.getByRole("option", { name: new RegExp(name) }).click();
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toBeHidden();

  // Closed until somebody asks.
  const person = page.locator("main").getByRole("button", { name });
  await expect(page.getByText(email)).toHaveCount(0);
  await person.click();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText("Senior engineer, Platform")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open profile" })).toHaveAttribute("href", `/people/${ingrid.id}`);
  await expectUsable(page, "the card of a contact");
  await page.keyboard.press("Escape");
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(person).toBeFocused();

  // An engagement keeps what it took over, and its report, whatever happens to the field.
  const engagement = await send(admin, "post", "/api/engagements", { title: `Portal ${c.m}`, customerId: c.id, type: "web_app" });
  await send(admin, "put", `/api/engagements/${engagement.id}/scope`, { items: [{ kind: "host", value: "10.42.16.24" }] });
  const kept = async () => {
    const report = await send<{ data: { scope: unknown }; content: unknown }>(admin, "get", `/api/engagements/${engagement.id}/report`);
    return { report: [report.data.scope, report.content], taken: await db.InventorySnapshot.where({ engagementId: engagement.id, field: key }).select("text", "value").all() };
  };
  const { targets } = await send<{ targets: { target: string; assets: { fields: { field: string; stamp: string }[] }[] }[] }>(admin, "get", `/api/engagements/${engagement.id}/inventory/offer`);
  const { stamp } = targets[0]!.assets[0]!.fields.find((f) => f.field === key)!;
  await send(admin, "post", `/api/engagements/${engagement.id}/inventory`, { targets: [{ target: targets[0]!.target, assetId: portal, fields: [{ field: key, stamp }] }] });
  const before = await kept();
  expect(before.taken).toMatchObject([{ text: name }]);

  // Another name for the field, and it goes to the archive: what was filled in is still there.
  const url = `/api/inventory/settings/fields/${field.id}`;
  await send(admin, "put", url, { field: { label: `${label} at night`, type: "person", multiple: true, appliesTo: ["ip"] } });
  await page.reload();
  await expect(page.locator("main").getByText(`${label} at night`)).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name })).toBeVisible();
  await send(admin, "post", `${url}/state`, { archived: true });
  await page.reload();
  await expect(page.locator("main").getByText(label)).toHaveCount(0);
  expect(await kept()).toEqual(before);
  await page.goto(`/engagements/${engagement.id}/report`);
  await expect(page.getByRole("cell", { name: "10.42.16.24" }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await send(admin, "post", `${url}/state`, { archived: false });

  // Somebody outside the team sees a field when it is shared with them: a name, and no way to reach them.
  const role = await send(admin, "post", "/api/roles", { name: `Only assets ${c.m}`, permissions: ["inventory.view_all"] });
  const { password } = seedAdmin();
  const reader = `reader.${c.m}@nordlys.example`;
  await send(admin, "post", "/api/users", { email: reader, name: `Reader ${c.m}`, roleId: role.id, customerId: c.id, password });
  const theirs = await playwright.request.newContext({ baseURL });
  expect((await theirs.post("/api/auth/login", { data: { email: reader, password } })).ok()).toBe(true);
  const look = () => send<{ asset: { facts: { key: string; who: { name: string }[] }[] } }>(theirs, "get", `/api/inventory/assets/${portal}`);
  const unshared = await look();
  expect(Object.entries(unshared.asset).filter(([, v]) => JSON.stringify(v ?? "").includes(name))).toEqual([]);
  // Ingrid works where they do. The other one is of the security team.
  const tester = (await db.User.where({ email: PEOPLE.tester }).select("id", "name", "email").first())!;
  await add(c.id, [{ type: "ip", value: "10.42.16.24", fields: { [key]: [{ person: ingrid.id }, { person: tester.id }] } }]);
  await send(admin, "put", url, { field: { label, type: "person", multiple: true, appliesTo: ["ip"], shared: true } });
  const seen = await look();
  expect(seen.asset.facts.find((f) => f.key === key)!.who.map((w) => w.name)).toEqual([name, tester.name]);
  expect(JSON.stringify(seen)).not.toContain("@");
  expect(await (await theirs.get(`/api/people/${ingrid.id}`)).text()).toContain(email);
  expect((await theirs.get(`/api/people/${tester.id}`)).status()).toBe(404);
  await theirs.dispose();
});
