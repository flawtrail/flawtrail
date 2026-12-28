import { randomUUID } from "node:crypto";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

// The pages for customers, from the first word about one to the moment somebody
// who works there signs in. Who gets to see what is in customers.spec.ts.

const stamp = randomUUID().slice(0, 6);

test("a customer from nothing to its own person signed in", async ({ page, browser, baseURL }) => {
  const name = `Lofoten Seil ${stamp}`;
  await page.goto("/customers");
  await hydrated(page);
  await page.getByRole("button", { name: "New customer" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name", { exact: true }).fill(name);
  // The key comes from the name, and can be another one.
  await expect(form.getByLabel("Key", { exact: true })).toHaveValue("LOFOT");
  await form.getByLabel("Key", { exact: true }).fill(`L${stamp.slice(-5)}`);
  await form.getByLabel("Contact person").fill("Siv Lie");
  await form.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const at = page.url().split("/").at(-1)!.split("?")[0]!;

  // A system and an engagement start out as theirs.
  await page.getByRole("button", { name: "Add system" }).click();
  const system = page.getByRole("dialog");
  await system.getByLabel("Name", { exact: true }).fill(`Booking ${stamp}`);
  await system.getByLabel("Key", { exact: true }).fill(`B${stamp}`);
  await expect(system.getByRole("combobox", { name: "Customer" })).toContainText(name);
  await system.getByRole("button", { name: "Add system" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`Booking ${stamp}`) })).toBeVisible();
  await page.goto(`/customers/${at}`);
  await hydrated(page);
  await page.getByRole("button", { name: "New engagement" }).click();
  const engagement = page.getByRole("dialog");
  await engagement.getByLabel("Title").fill(`Booking test ${stamp}`);
  await expect(engagement.getByRole("combobox", { name: "Customer" })).toContainText(name);
  await engagement.getByRole("combobox", { name: "Add a system" }).click();
  // Only what is theirs can be tested for them.
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: new RegExp(`Booking ${stamp}`) }).click();
  await engagement.getByRole("button", { name: "Create engagement" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Booking test ${stamp}` })).toBeVisible();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  // Somebody there gets an account from the customer's page.
  await page.goto(`/customers/${at}`);
  await hydrated(page);
  await expectNoHorizontalOverflow(page);
  await page.getByRole("link", { name: "Add", exact: true }).click();
  const person = page.getByRole("dialog");
  await expect(person.getByRole("combobox", { name: "Works at" })).toContainText(name);
  await expect(person.getByRole("combobox", { name: "Role" })).toContainText("Customer contact");
  await person.getByRole("combobox", { name: "Role" }).click();
  // Not a role for your own people.
  await expect(page.getByRole("option", { name: /Security lead|Admin|Pentester/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const email = `siv-${stamp}@lofoten.example`;
  const { password } = seedAdmin();
  await person.getByLabel("Name", { exact: true }).fill("Siv Lie");
  await person.getByLabel("Email").fill(email);
  await person.getByLabel("Password").fill(password);
  await person.getByRole("button", { name: "Add person" }).click();
  await expect(person).toBeHidden();

  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  try {
    const theirs = await context.newPage();
    await theirs.goto("/login");
    await hydrated(theirs);
    await theirs.getByLabel("Email").fill(email);
    await theirs.getByLabel("Password").fill(password);
    await theirs.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(theirs.getByRole("heading", { level: 1, name: /, Siv$/ })).toBeVisible();
    // Nothing was delivered yet, so there is nothing: not even that a test is planned.
    await theirs.goto("/engagements");
    await expect(theirs.getByRole("heading", { level: 1, name: "Engagements" })).toBeVisible();
    await expect(theirs.getByText(`Booking test ${stamp}`)).toHaveCount(0);
    await expect(theirs.getByRole("link", { name: "Customers" })).toHaveCount(0);
    await theirs.goto(`/customers/${at}`);
    await expect(theirs).toHaveURL(/\/$/);
  } finally {
    await context.close();
  }
});

test("lists can be narrowed down to one customer", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const { items } = (await (await api.get("/api/customers")).json()) as { items: { id: string; key: string; name: string }[] };
  const { id, name } = items.find((c) => c.key === "FJELL")!;
  await api.dispose();
  for (const [path, theirs, others] of [
    ["/engagements?status=all", "Customer pages", "Payments API"],
    ["/systems", "Fjellnett customer pages", "Payments API"],
  ] as const) {
    await page.goto(path);
    await hydrated(page);
    await expect(page.getByText(others, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await page.getByRole("combobox", { name: "Customer" }).click();
    await page.getByRole("option", { name }).click();
    await expect(page).toHaveURL(new RegExp(`customer=${id}`));
    await expect(page.getByRole("main").getByText(others, { exact: true }).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByRole("main").getByText(theirs, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.goto(`/findings?customer=${id}`);
  await expect(page.getByText("Grid invoices of other customers can be opened by number").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Any merchant can refund another merchant's payments")).toHaveCount(0);
});

test("a system moves to another customer once you have seen what goes along", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const post = async (url: string, data: object) => ((await (await api.post(url, { data })).json()) as { id: string }).id;
  const key = `MV${stamp.slice(-4)}`.toUpperCase();
  const to = await post("/api/customers", { name: `Vega Fisk ${stamp}`, key: `V${stamp.slice(-4)}`.toUpperCase() });
  const system = await post("/api/systems", { key, name: `Auction ${stamp}` });
  await post("/api/engagements", { title: `Auction test ${stamp}`, type: "web_app", systemIds: [system] });
  await page.goto(`/systems/${system}`);
  await hydrated(page);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Move to another customer…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Customer" }).click();
  await page.getByRole("option", { name: `Vega Fisk ${stamp}` }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByText(`Auction test ${stamp}`)).toBeVisible();
  await dialog.getByRole("button", { name: /^Move/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("main").getByRole("link", { name: `Vega Fisk ${stamp}` })).toBeVisible();
  const { items } = (await (await api.get(`/api/engagements?status=all&customer=${to}`)).json()) as { items: { title: string }[] };
  expect(items.map((e) => e.title)).toEqual([`Auction test ${stamp}`]);
  await api.dispose();
});

test("only who works for a customer hears that there are any", async ({ playwright, baseURL }) => {
  const told = async (who: string) => {
    const api = await apiAs(playwright, baseURL!, who);
    const [me, page] = [await (await api.get("/api/auth/me")).json(), await (await api.get("/api/customers")).json()];
    await api.dispose();
    expect(me.customers.any, `${who}: the menu goes by what the page would show`).toBe(page.items.length > 0);
    return me.customers.any as boolean;
  };
  expect(await told("admin")).toBe(true);
  expect(await told("owner"), "somebody who owns a system here").toBe(false);
});
