import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { closeDb, db, json } from "@flawtrail/db";
import { byHand, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";
import { installFile, pluginFile, remove } from "./plugin-helpers";

// The settings of the asset inventory: a field of one's own from the sheet to an asset's form, what is different for one
// customer, who sees it, and what a source may do. Each test has a customer, a field, a role or a source of its own, and
// takes it away again: the settings for every customer stay as they were.

test.afterAll(() => closeDb());

const mark = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
async function customer(admin: APIRequestContext, hosts = 1) {
  const m = mark();
  const r = await admin.post("/api/customers", { data: { name: `Aster ${m}`, key: `A${m.slice(-6)}`.toUpperCase() } });
  expect(r.ok(), await r.text()).toBe(true);
  const { id } = (await r.json()) as { id: string };
  const assets = Array.from({ length: hosts }, (_, i) => ({ type: "ip" as const, value: `10.42.16.${24 + i}`, hostname: `portal-0${i + 1}.aster.internal` }));
  const { results } = await takeIn(db, { source: await byHand(db), customerId: id, assets, byId: null, held: true });
  return { id, name: `Aster ${m}`, asset: results[0]!.assetId!, away: async () => expect((await admin.delete(`/api/customers/${id}`)).ok()).toBe(true) };
}
const settings = (tab: string, more = "") => `/settings/inventory?tab=${tab}${more}`;
/** The box itself lies hidden under what is drawn. A person presses the label. */
const press = (box: Locator) => box.locator("xpath=ancestor::label").click();
const save = (page: Page) => page.getByRole("button", { name: "Save changes" });
const choose = async (page: Page, box: ReturnType<Page["getByRole"]>, option: string | RegExp) => {
  await box.click();
  await page.getByRole("option", { name: option }).click();
};

test("a field of one's own: made with a preview, filled in, put away and deleted", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const name = `Backup contact ${mark()}`;
  const key = name.toLowerCase().replaceAll(" ", "_");
  const help = `Who to call at night. ${key.slice(-8)}`;
  await page.goto(settings("fields"));

  // Escape closes the sheet, nothing is made, and the keyboard is where it was.
  const add = page.getByRole("button", { name: "Add field" });
  const sheet = page.getByRole("dialog", { name: "New field" });
  await add.click();
  await expect(sheet.getByRole("textbox", { name: "Field name" })).toBeFocused();
  await sheet.getByRole("textbox", { name: "Field name" }).fill("Something else");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(add).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(sheet.getByRole("textbox", { name: "Field name" })).toHaveValue("");
  await sheet.getByRole("textbox", { name: "Field name" }).fill(name);
  await expect(sheet.getByRole("textbox", { name: "Key" })).toHaveValue(key);
  await choose(page, sheet.getByRole("combobox", { name: "Type" }), "Person");
  await sheet.getByText("Some types").click();
  for (const box of [sheet.getByRole("checkbox", { name: "IP addresses" }), sheet.getByRole("checkbox", { name: "Hosts" }), sheet.getByRole("checkbox", { name: "Allow multiple people" })]) await press(box);
  await sheet.getByRole("textbox", { name: "Help text" }).fill(help);
  // The preview is the real input, with its help under it.
  const preview = sheet.getByRole("region", { name: "Preview" });
  await expect(preview.getByText(help)).toBeVisible();
  await expect(preview.getByPlaceholder("Find a person or a group")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  // Twice quickly makes one.
  await sheet.getByRole("button", { name: "Create field" }).dblclick();
  await expect(sheet).toBeHidden();
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toHaveCount(1);

  // It is in the form of an asset, and not among the fields of findings.
  await page.goto(`/inventory/${c.asset}`);
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("dialog").getByText(help)).toBeVisible();
  await page.goto("/library/fields");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);

  // One without values can go for good. First it is put away and taken back.
  await page.goto(settings("fields"));
  const more = page.getByRole("button", { name: `More for “${name}”` });
  await more.click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: /in the archive$/ }).click();
  await more.click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect(row).toHaveCount(1);
  await more.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect.poll(() => db.FieldDefinition.where({ entity: "asset", key }).first()).toBeNull();
  await c.away();
});

test("fields are put in order with the keyboard", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no keyboard for this");
  const m = mark();
  const last = (await db.FieldDefinition.where({ entity: "asset" }).orderBy((f) => f.order.desc()).first())!.order;
  const ids = await Promise.all(["one", "two"].map(async (n, i) => (await db.FieldDefinition.create({ entity: "asset", key: `${n}_${m}`, label: `${n} ${m}`, type: "text", order: last + 1 + i })).id));
  try {
    await page.goto(settings("fields"));
    const names = page.getByRole("row").filter({ hasText: m });
    await expect(names).toHaveText([new RegExp(`one ${m}`), new RegExp(`two ${m}`)]);
    const grip = page.getByRole("button", { name: `Move “two ${m}”` });
    await grip.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Move up" }).press("Enter");
    await expect(names).toHaveText([new RegExp(`two ${m}`), new RegExp(`one ${m}`)]);
    await expect(grip).toBeFocused();
    // The page shows it at once. This is about what is there the next time.
    await expect.poll(async () => (await db.FieldDefinition.where((f) => f.id.in(ids)).orderBy((f) => f.order.asc()).select("label").all()).map((f) => f.label)).toEqual([`two ${m}`, `one ${m}`]);
    await page.reload();
    await expect(names).toHaveText([new RegExp(`two ${m}`), new RegExp(`one ${m}`)]);
  } finally {
    await db.FieldDefinition.where((f) => f.id.in(ids)).deleteAndCount();
  }
});

test("from the inventory to its settings and back, with both menus showing where one is", async ({ page, playwright, baseURL, isMobile }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  await page.goto(`/inventory?customer=${c.id}&q=portal`);
  await expect(page.getByText("10.42.16.24").and(page.locator(":visible"))).toHaveCount(1);
  await page.getByRole("button", { name: "Inventory settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Asset inventory" })).toBeVisible();
  // It opens for the customer that was on the page.
  await expect(page.getByRole("combobox", { name: "Whose settings" })).toContainText(c.name);
  if (!isMobile) {
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Asset inventory" })).toHaveAttribute("aria-current", "page");
  }
  await page.getByRole("tab", { name: "Tags & exposure" }).click();
  await expect(page).toHaveURL(new RegExp(`tab=tags&customer=${c.id}`));
  await page.locator('a[href^="/inventory?"]').filter({ hasText: "Asset inventory" }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory\\?.*customer=${c.id}.*q=portal`));
  await c.away();
});

test("one customer has a history of its own length, and hears what that deletes", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const at = Date.now();
  await db.InventoryChange.createAndCount(Array.from({ length: 12 }, (_, i) => ({ id: `e2e${mark()}${i}`, assetId: c.asset, customerId: c.id, kind: "note", what: "added", before: null as never, after: null as never, observedAt: new Date(at - i * 60_000), at: new Date(at - i * 60_000) })));
  const there = await db.InventoryChange.where({ assetId: c.asset }).all();

  await page.goto(settings("access", `&customer=${c.id}`));
  await expect(page.getByText("The same as for every customer")).toHaveCount(2);
  const length = page.getByRole("spinbutton", { name: "Changes for each asset" });
  await length.fill("5");
  await length.press("Tab");
  await expect(page.getByText(`Only for ${c.name}`)).toBeVisible();
  await save(page).click();
  const asked = page.getByRole("dialog", { name: "This deletes something" });
  await expect(asked).toContainText(`${there.length - 5} changes in the history of 1 asset`);
  await asked.getByRole("button", { name: "Cancel" }).click();
  expect((await db.InventoryPolicy.first({ id: c.id }))?.data ?? null).toBeNull();
  await save(page).click();
  await asked.getByRole("button", { name: "Save and delete" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  expect((await db.InventoryPolicy.first({ id: c.id }))!.data).toMatchObject({ history: { keep: "changes", changes: 5 } });

  // It is listed under General, and goes back to the usual with one press.
  await page.goto("/settings/inventory");
  await expect(page.getByRole("link", { name: new RegExp(c.name) })).toBeVisible();
  await page.goto(settings("access", `&customer=${c.id}`));
  await page.getByRole("button", { name: "Use the same as for every customer" }).click();
  await expect(page.getByText("The same as for every customer")).toHaveCount(2);
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect.poll(async () => (await db.InventoryPolicy.first({ id: c.id }))?.data ?? {}).toEqual({});
  await c.away();
});

test("a customer is deleted with its inventory, and the question says how much that is", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin, 3);
  const source = await sourceFor(db, "plugin", `plugin:e2e-${mark()}`, "Register", { customers: [c.id, "own"] });
  try {
    await page.goto(`/customers/${c.id}`);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    const asked = page.getByRole("dialog", { name: `Delete ${c.name}?` });
    await expect(asked).toContainText("3 assets");
    await asked.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(`Deleted ${c.name}`)).toBeVisible();
    expect(await db.InventoryAsset.where({ customerId: c.id }).all()).toEqual([]);
    expect(await db.InventorySpace.where({ customerId: c.id }).all()).toEqual([]);
    expect((await db.InventorySource.first({ id: source.id }))!.rules).toMatchObject({ customers: ["own"] });
  } finally {
    await db.InventorySource.where({ id: source.id }).deleteFirst();
  }
});

test("changes that aren't saved are asked about before they are lost", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  await page.goto(settings("tags", `&customer=${c.id}`));
  await press(page.getByRole("checkbox", { name: "Assets have the tags of the network they are in" }));
  // The tabs of the same form keep it.
  await page.getByRole("tab", { name: "Screenshots" }).click();
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("tab", { name: "Sources" }).click();
  const asked = page.getByRole("dialog", { name: "Save your changes?" });
  await asked.getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(/tab=images/);
  await page.getByRole("tab", { name: "Sources" }).click();
  await asked.getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/tab=sources/);
  expect(await db.InventoryPolicy.first({ id: c.id })).toBeNull();
  await c.away();
});

test("roles against what they can do is the same as under Roles", async ({ page, isMobile }) => {
  const name = `Looks after hosts ${mark()}`;
  const role = await db.Role.create({ key: name.replaceAll(" ", "-"), name, permissions: ["findings.write"] });
  const now = async () => [...(await db.Role.first({ id: role.id }))!.permissions].sort();
  try {
    await page.goto(settings("access"));
    // A table where there is room, role by role on a phone. Both have the same names for a screen reader.
    const tick = (r: string, can: string) => (isMobile ? page.getByRole("group", { name: r }).getByRole("checkbox", { name: can }) : page.getByRole("checkbox", { name: `${r}: ${can}` }));
    await expect(tick("Admin", "See all assets")).toBeDisabled();
    await press(tick(name, "Add and change"));
    await expect(page.getByText(/^Doesn't see any assets yet/).and(page.locator(":visible"))).toHaveCount(1);
    await press(tick(name, "See assets of their systems"));
    expect(await now()).toEqual(["findings.write"]);
    await save(page).click();
    await expect.poll(now).toEqual(["findings.write", "inventory.edit", "inventory.view"]);
    await expectNoHorizontalOverflow(page);
    await page.goto("/settings/roles");
    await expect(page.getByText(name).first()).toBeVisible();
    await page.goto(settings("access"));
    await press(tick(name, "Add and change"));
    await save(page).click();
    await expect.poll(now).toEqual(["findings.write", "inventory.view"]);
  } finally {
    await db.Role.where({ id: role.id }).deleteFirst();
  }
});

test("a source gets rules and a mapping, tried on a record before they are saved", async ({ page, playwright, baseURL, isMobile }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const m = mark();
  const source = await sourceFor(db, "plugin", `plugin:e2e-${m}`, `Register ${m}`, { customers: ["*"], creates: "auto", others: "auto" });
  try {
    await page.goto(settings("sources"));
    await page.getByRole("link", { name: new RegExp(`Register ${m}`) }).and(page.locator(":visible")).first().click();
    await expect(page.getByRole("heading", { name: new RegExp(`Register ${m}`) })).toBeVisible();
    await page.getByRole("radiogroup", { name: "Fill in fields" }).getByText("Review").click();
    await page.getByRole("textbox", { name: "A record from the source, as JSON" }).fill(JSON.stringify({ type: "ip", value: "10.42.16.24", os: "Debian 13" }));
    await choose(page, page.getByRole("combobox", { name: "Customer" }), c.name);
    await page.getByRole("button", { name: "Try this record" }).click();
    await expect(page.getByText(/Operating system.*Debian 13/).first()).toBeVisible();
    // Nothing happened: neither the rules nor the asset.
    expect((await db.InventorySource.first({ id: source.id }))!.rules).toMatchObject({ others: "auto" });
    expect((await db.InventoryAsset.first({ id: c.asset }))!.os).toBe("");
    await expectNoHorizontalOverflow(page);
    await save(page).click();
    await expect.poll(async () => (await db.InventorySource.first({ id: source.id }))!.rules).toMatchObject({ others: "review" });
    await page.getByRole("button", { name: "All sources" }).click();
    await expect(page).toHaveURL(/tab=sources$/);
    if (!isMobile) await expect(page.getByRole("row", { name: new RegExp(`Register ${m}`) })).toContainText("Review");
  } finally {
    await db.InventorySource.where({ id: source.id }).deleteFirst();
    await c.away();
  }
});

test("a plugin that looks addresses up has its settings beside it, and its own icon in the menu", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const m = mark();
  const id = `e2e-look-${m}`, name = `Lookup ${m}`;
  const c = await customer(admin);
  // No test asks anybody about an address: this one answers with nothing.
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#1e3c41"/></svg>`;
  const file = pluginFile({ id, name, permissions: ["read:inventory", "write:inventory"], actions: [{ id: "lookUp", label: `Look up in ${name}`, icon: "radar", places: ["asset"], assets: ["ip"], who: "edit" }] }, "{ actions: { lookUp: async () => ({}) } }", {}, { icon });
  const { files } = (await (await admin.get("/api/plugins")).json()).policy as { files: boolean };
  await admin.patch("/api/plugins/policy", { data: { files: true } });
  try {
    await installFile(admin, file);
    expect((await admin.patch(`/api/plugins/${id}`, { data: { enabled: true } })).ok()).toBe(true);
    const source = (await db.InventorySource.first({ key: `plugin:${id}` }))!;
    await db.InventorySource.where({ id: source.id }).updateFirst({ rules: json({ ...(source.rules as object), customers: [c.id] }) });
    const { results } = await takeIn(db, { source: await byHand(db), customerId: c.id, assets: [{ type: "ip", value: "9.9.9.24" }], byId: null, held: true });

    await page.goto(settings("sources"));
    await page.getByRole("link", { name: `Settings of ${name}` }).filter({ visible: true }).click();
    await expect(page).toHaveURL(new RegExp(`/settings/plugins/${id}$`));
    await page.goto(`/inventory/sources?customer=${c.id}`);
    await page.getByRole("group", { name }).getByRole("link", { name: "Plugin settings" }).click();
    await expect(page).toHaveURL(new RegExp(`/settings/plugins/${id}$`));

    await page.goto(`/inventory/${results[0]!.assetId}`);
    await page.getByRole("button", { name: "More actions" }).click();
    const item = page.getByRole("menuitem", { name: `Look up in ${name}` });
    await expect.poll(() => item.locator("img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    await expectUsable(page, "the menu with a plugin's icon");
  } finally {
    await remove(admin, id);
    await admin.patch("/api/plugins/policy", { data: { files } });
    await db.InventorySource.where({ key: `plugin:${id}` }).deleteFirst();
    await c.away();
  }
});

test("everybody can use every tab, also on a phone", async ({ page, playwright, baseURL }) => {
  test.setTimeout(240_000);
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await customer(admin);
  const m = mark();
  const source = await sourceFor(db, "plugin", `plugin:e2e-${m}`, `Register ${m}`, { customers: [c.id] });
  const look = async (what: string) => {
    await expect(page.getByRole("tab", { selected: true })).toBeInViewport();
    await expectNoHorizontalOverflow(page);
    await expectUsable(page, what);
  };
  try {
    for (const tab of ["general", "types", "fields", "tags", "enrichment", "sources", "images", "access"]) {
      await page.goto(settings(tab));
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
      await look(tab);
    }
    await page.goto(settings("access", `&customer=${c.id}`));
    await look("one customer");
    await page.goto(settings("sources", `&source=${source.id}`));
    await look("the rules of a source");
    await page.goto(settings("fields"));
    await page.getByRole("button", { name: "Add field" }).click();
    await expect(page.getByRole("dialog", { name: "New field" })).toBeVisible();
    await expectUsable(page, "a new field");
  } finally {
    await db.InventorySource.where({ id: source.id }).deleteFirst();
    await c.away();
  }
});

test("nobody without the right for it opens the settings", async ({ page, playwright, baseURL }) => {
  const tester = await apiAs(playwright, baseURL!, "tester");
  for (const path of ["", "/access", "/fields", "/sources"]) expect((await tester.get(`/api/inventory/settings${path}`)).status()).toBe(403);
  await page.goto("/settings/inventory");
  await expect(page.getByRole("tab", { name: "General" })).toBeVisible();
});
