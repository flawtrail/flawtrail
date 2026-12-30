import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { byHand, takeIn } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// Finding something in the asset inventory: filters that one adds beside the search, filters that one writes, and what the
// search offers to somebody who doesn't know that there are any. Each test has a customer of its own.

test.afterAll(() => closeDb());

const [WEB, API, DB, MAIL] = ["10.42.16.24", "10.42.16.25", "10.42.17.5", "10.42.18.9"];
async function filled(admin: APIRequestContext) {
  const m = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  const { id } = (await (await admin.post("/api/customers", { data: { name: `Aster ${m}`, key: `S${m.slice(-6)}`.toUpperCase() } })).json()) as { id: string };
  await takeIn(db, {
    source: await byHand(db), customerId: id, byId: null, held: true,
    assets: [
      { type: "ip", value: WEB, hostname: "web-01", tags: ["PCI", "Edge"], environment: "Production", services: [{ port: 443, name: "https", software: [{ product: "nginx", version: "1.28.0" }] }, { port: 8443, name: "https", software: [{ product: "Jetty" }] }] },
      { type: "ip", value: API, hostname: "api-01", tags: ["Edge"], services: [{ port: 8443, name: "https", software: [{ product: "nginx", version: "1.26.3" }] }] },
      { type: "ip", value: DB, hostname: "db-01", tags: ["PCI"], services: [{ port: 5432, name: "postgresql", software: [{ product: "PostgreSQL", version: "18.1" }] }] },
      { type: "ip", value: MAIL, hostname: "mail-01" },
    ],
  });
  return { id, page: `/inventory?customer=${id}`, away: async () => expect((await admin.delete(`/api/customers/${id}`)).ok()).toBe(true) };
}
/** The addresses in the list, once it has these. */
const lists = async (page: Page, keys: string[]) => {
  const rows = page.locator("main").getByRole("link", { name: /^10\.42\.\d+\.\d+(?![\d/])/ }).filter({ visible: true });
  await expect.poll(async () => (await rows.allInnerTexts()).map((t) => /10\.42\.\d+\.\d+/.exec(t)![0]).sort()).toEqual([...keys].sort());
};
const bar = (page: Page) => page.getByRole("search", { name: "Search and filters" });
const box = (page: Page) => bar(page).getByRole("combobox");
const at = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

test("a filter that somebody adds, with what it excludes, and it is still there after Back", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await filled(admin);
  await page.goto(c.page);
  await lists(page, [WEB, API, DB, MAIL]);

  // It opens at once, with how many there are of each.
  await bar(page).getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("menuitem", { name: "Software" }).click();
  const values = page.getByRole("dialog");
  await expect(values.getByText("nginx")).toBeVisible();
  await expectUsable(page);
  await values.getByText("nginx").click();
  await lists(page, [WEB, API]);
  await values.getByText("is not", { exact: true }).click();
  await lists(page, [DB, MAIL]);
  await page.keyboard.press("Escape");
  await expect(bar(page).getByRole("button", { name: /Software\s*is not\s*nginx/ })).toBeVisible();
  expect(at(page)).toMatchObject({ software: "!nginx" });

  // One that was added and has nothing in it goes away again.
  await bar(page).getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("menuitem", { name: "Hostname" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar(page).getByRole("button", { name: "Hostname" })).toHaveCount(0);

  await page.locator("main").getByRole("link", { name: /^10\.42\.17\.5/ }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(DB);
  await page.goBack();
  await expect(bar(page).getByRole("button", { name: /Software\s*is not\s*nginx/ })).toBeVisible();
  await lists(page, [DB, MAIL]);
  await expectNoHorizontalOverflow(page);
  await bar(page).getByRole("button", { name: "Clear filters" }).click();
  await lists(page, [WEB, API, DB, MAIL]);
  await c.away();
});

test("filters that somebody writes become the same as those they choose", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await filled(admin);
  await page.goto(c.page);
  await lists(page, [WEB, API, DB, MAIL]);

  // With the arrow keys: the name of a filter first, and then one of its values.
  if (isMobile(page)) await box(page).click();
  else await page.keyboard.press("/");
  await expect(box(page)).toBeFocused();
  await box(page).pressSequentially("serv");
  await expect(page.getByRole("option", { name: /^Service/ })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("service:");
  await expect(page.getByRole("option", { name: /Service is HTTPS/ })).toBeVisible();
  await box(page).pressSequentially("post");
  await page.getByRole("option", { name: /Service is PostgreSQL/ }).click();
  await lists(page, [DB]);
  await expect(box(page)).toHaveValue("");
  await expect(bar(page).getByRole("button", { name: /Service\s*is\s*PostgreSQL/ })).toBeVisible();
  await bar(page).getByRole("button", { name: "Clear filters" }).click();

  // All of it at once. nginx is on 8443 at one address, and beside it at another.
  await box(page).fill("port:8443 software:nginx -tag:PCI 01");
  await box(page).press("Enter");
  await lists(page, [API]);
  await expect(box(page)).toHaveValue("01");
  expect(at(page)).toMatchObject({ port: "8443", software: "nginx", tag: "!PCI", q: "01" });
  await expect(bar(page).getByRole("button", { name: /Open port\s*is\s*8443/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await c.away();
});

test("a search that finds nothing offers the filter that does", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await filled(admin);
  await page.goto(c.page);
  await lists(page, [WEB, API, DB, MAIL]);
  await box(page).fill("jett");
  await box(page).press("Enter");
  await expect(page.getByText("Nothing matches these filters")).toBeVisible();
  await page.locator("main").getByRole("button", { name: /Software is Jetty/ }).click();
  await lists(page, [WEB]);
  expect(at(page).q).toBeUndefined();

  // While somebody is still writing a filter, the list stays as it is.
  await bar(page).getByRole("button", { name: "Clear filters" }).click();
  await box(page).pressSequentially("port:4");
  await expect(page.getByRole("option", { name: /Open port is 443\/tcp/ })).toBeVisible();
  await lists(page, [WEB, API, DB, MAIL]);
  await page.getByRole("option", { name: /Open port is 443\/tcp/ }).click();
  await lists(page, [WEB]);
  await c.away();
});
