import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect, isMobile } from "./fixtures";
import { apiAs, engagementIds, everyPage, goInApp } from "./helpers";

// What a page says when the server doesn't answer: that it couldn't load, with a way to try
// again. Not nothing, and not that there is nothing (composables/useLoaded.ts).

let admin: APIRequestContext;
test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
});
test.afterAll(() => admin.dispose());

/** From now on nothing that the page asks for comes back. */
const cut = (page: Page) => page.route("**/api/**", (r) => (r.request().method() === "GET" ? r.abort() : r.continue()));
const again = (page: Page) => page.getByRole("button", { name: "Try again" });

/** Not in here: signed out or printed, nothing to load, or the frame around the others. A plugin's own screen has its own test. */
const LEFT_OUT = /^(login|new-password|second-step|oauth|shared|print|settings\.vue$|settings\/display|plugins|settings\/plugins\/\[id\]|engagements\/\[id\]\.vue$|engagements\/\[id\]\/plugins)/;
const NOTHING = /\bNo [a-z ]+ yet\b|^Nothing |Nobody here|up to date|Everything is running|^No (open|pending|custom)/;

test("every page says when it couldn't load, and none says that there is nothing", async ({ page }) => {
  test.skip(isMobile(page), "The same on a phone");
  test.setTimeout(240_000);
  const id = (await engagementIds(admin))["PT-26-014"]!;
  const pages = await everyPage(admin, id, LEFT_OUT);
  expect(pages.length).toBeGreaterThan(45);

  for (const path of pages) {
    // A tab of an engagement that is open already, and any other page from one that loads nothing.
    const tab = /^\/engagements\/[^/]+\/./.test(path);
    await page.goto(tab ? `/engagements/${id}` : "/settings/display");
    await cut(page);
    await goInApp(page, path);
    await expect.soft(again(page).first(), `${path} says that it couldn't load`).toBeVisible();
    await expect.soft(page.locator("#__nuxt main").getByText(NOTHING), `${path} says that there is nothing`).toHaveCount(0);
    await page.unrouteAll();
  }
});

test("trying again shows the page once the server answers", async ({ page }) => {
  for (const [path, heading, asks] of [["/retests", "Retests", "/api/findings?"], ["/settings/sign-in", "Sign-in", "/api/settings/sign-in"]] as const) {
    await page.goto("/settings/display");
    await cut(page);
    await goInApp(page, path);
    await expect(again(page)).toBeVisible();
    // This button is there until the page has asked again, so it says nothing about the second time.
    // A request that fails is sent once more by itself before the page gives up.
    let failed = 0;
    const gaveUp = page.waitForEvent("requestfailed", (r) => r.url().includes(asks) && ++failed === 2);
    await Promise.all([gaveUp, again(page).click()]);
    await expect(again(page)).toBeEnabled();
    await page.unrouteAll();
    await again(page).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(again(page)).toHaveCount(0);
  }
});

test("a dialog says when it couldn't load what there is to choose, and the page stays", async ({ page }) => {
  await page.goto("/settings/display");
  await page.route(/\/api\/(workspace|vendors|checklist-templates)/, (r) => r.abort());
  await goInApp(page, "/engagements");
  await page.getByRole("button", { name: "New engagement" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New engagement" });
  await expect(dialog.getByRole("alert")).toHaveText("Couldn't load everything you can choose here. Close this and try again.");
  await expect(page.getByRole("heading", { level: 1, name: "Engagements", includeHidden: true })).toBeAttached();
});

test("somebody who was signed out in the meantime signs in and comes back", async ({ page }) => {
  for (const path of ["/retests", "/settings/sign-in"]) {
    await page.goto("/settings/display");
    await page.route("**/api/**", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 401, json: { statusCode: 401 } }) : r.continue()));
    await goInApp(page, path);
    await expect(page).toHaveURL(`/login?next=${path}`);
    await page.unrouteAll();
  }
});

test("what is on the page stays when it can't be loaded again after a change", async ({ page }) => {
  const post = async (path: string, data: object) => {
    const r = await admin.post(path, { data });
    expect(r.ok(), await r.text()).toBe(true);
    return ((await r.json()) as { id: string }).id;
  };
  const engagement = await post("/api/engagements", { title: "Ferry terminal booking", type: "web_app" });
  try {
    const finding = await post(`/api/engagements/${engagement}/findings`, { title: "Session stays open after signing out", severity: "medium" });

    await page.goto(`/engagements/${engagement}`);
    await cut(page);
    await page.getByRole("button", { name: "Start testing" }).click();
    await expect(page.getByText("Couldn't refresh this page")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1, name: "Ferry terminal booking" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Engagement" }).getByRole("link")).not.toHaveCount(0);
    await page.unrouteAll();

    await page.goto(`/engagements/${engagement}/findings/${finding}`);
    await cut(page);
    await page.getByRole("button", { name: /^Severity/ }).or(page.getByRole("combobox", { name: "Severity" })).first().click();
    await page.getByRole("option", { name: "Low" }).click();
    await expect(page.getByText("Couldn't refresh this page")).toHaveCount(1);
    await expect(page.locator('.ProseMirror[aria-label="Description"]')).toBeVisible();
    await page.unrouteAll();

    // The report asks again when somebody comes back to it, after the computer slept too.
    await page.goto(`/engagements/${engagement}/report`);
    const sections = page.locator("main .ProseMirror");
    await expect(sections).not.toHaveCount(0);
    const before = await sections.count();
    await cut(page);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText("Couldn't refresh this page")).toHaveCount(1);
    await expect(sections).toHaveCount(before);
  } finally {
    await page.unrouteAll();
    await admin.delete(`/api/engagements/${engagement}`);
  }
});
