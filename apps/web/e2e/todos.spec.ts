import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs } from "./helpers";

// What somebody still has to write: put in with /todo, seen in the lists, and said
// before QA and before a delivery.

let admin: APIRequestContext;
let engagement: string;
const ok = async <T>(r: APIResponse): Promise<T> => {
  expect(r.ok(), await r.text()).toBe(true);
  return r.json() as Promise<T>;
};
const selected = (page: Page) => page.evaluate(() => String(getSelection()));

test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  engagement = (await ok<{ id: string }>(await admin.post("/api/engagements", { data: { title: `Gateway ${Date.now()}`, type: "web_app" } }))).id;
  await ok(await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "active" } }));
});
test.afterAll(async () => {
  await admin.delete(`/api/engagements/${engagement}`);
  await admin.dispose();
});
const finding = async (title: string) => (await ok<{ id: string }>(await admin.post(`/api/engagements/${engagement}/findings`, { data: { title, severity: "medium" } }))).id;

test("a TODO in a finding is seen in the list, and named before QA", async ({ page }) => {
  const id = await finding("Version of the gateway in every answer");
  await finding("Session cookie without Secure");

  await page.goto(`/engagements/${engagement}/findings/${id}`);
  const description = page.locator('.ProseMirror[aria-label="Description"]');
  await description.click();
  await page.keyboard.type("The gateway runs version /todo");
  await expect(page.getByRole("option", { name: /To-do/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("which one");
  await page.keyboard.press("End");
  await page.keyboard.type(", says its header.");
  await expect(description).toHaveText("The gateway runs version [TODO: which one], says its header.");
  await expect(description.locator(".sk-todo")).toHaveText("[TODO: which one]");
  const unfinished = page.getByRole("region", { name: "Unfinished" });
  await expect(unfinished.getByRole("button")).toHaveText([/which one.*Description/, /Impact/, /Steps to reproduce/, /Recommendation/]);
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();

  await page.goto(`/engagements/${engagement}/findings`);
  const others = page.getByRole("link", { name: "Session cookie without Secure" });
  await expect(others).toBeVisible();
  await expect(page.getByRole("link", { name: "1 TODO", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "With TODOs" }).click();
  await expect(others).toHaveCount(0);
  await expect(page).toHaveURL(/\?todos=1$/);
  await expectNoHorizontalOverflow(page);
  await page.getByRole("link", { name: "1 TODO", exact: true }).click();
  await expect.poll(() => selected(page)).toBe("[TODO: which one]");

  const send = page.getByRole("button", { name: "Send to QA" }).first();
  await send.click();
  const advice = page.getByRole("dialog", { name: "Check before you send to QA" });
  await expect(advice.getByText("1 TODO left and 3 empty sections")).toBeVisible();
  await advice.getByRole("button", { name: /Impact/ }).click();
  await expect(advice).toHaveCount(0);
  await expect(page.locator('.ProseMirror[aria-label="Impact"]')).toBeFocused();
  // It is said, and stops nobody.
  await send.click();
  await advice.getByRole("button", { name: "Send anyway" }).click();
  await expect(page.getByText("In review").first()).toBeVisible();
});

test("a new report says what is left to write, also before it is delivered", async ({ page, isMobile }) => {
  await page.goto(`/engagements/${engagement}/report`);
  const summary = page.locator(".ProseMirror .sk-todo").first();
  await expect(summary).toContainText("[TODO: Summarise");
  if (!isMobile) {
    const outline = page.getByRole("navigation", { name: "Report outline" });
    await expect(outline.getByRole("button", { name: "1 TODO", exact: true })).toHaveCount(2);
    await outline.getByRole("button", { name: "1 TODO", exact: true }).first().click();
    await expect.poll(() => selected(page)).toContain("[TODO: Summarise");
    await page.keyboard.type("Nothing serious was found.");
    await expect(outline.getByRole("button", { name: "1 TODO", exact: true })).toHaveCount(1);
    // The pages beside it are a draft, and show it too.
    await expect(page.locator(".sk-preview-pages mark.sk-todo").first()).toContainText("[TODO: Describe");
    await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
  }

  await page.goto(`/engagements/${engagement}/report?deliver=1`);
  const dialog = page.getByRole("dialog", { name: "Deliver the report" });
  await expect(dialog.getByText(isMobile ? "2 TODOs left in the text" : "1 TODO left in the text")).toBeVisible();
  await dialog.getByRole("button", { name: /TODO: Describe/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => selected(page)).toContain("[TODO: Describe");
});

test("a check before the delivery that fails says so, and nobody delivers before they have answered", async ({ page }) => {
  const fields = `**/api/engagements/${engagement}/findings/incomplete`;
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  await page.route(fields, async (route) => {
    await held;
    await route.abort();
  });
  await page.goto(`/engagements/${engagement}/report?deliver=1`);
  const dialog = page.getByRole("dialog", { name: "Deliver the report" });
  const deliver = dialog.getByRole("button", { name: /Deliver version/ });
  await expect(dialog.getByText(/left in the text/)).toBeVisible();
  await expect(deliver).toBeDisabled();
  answer();
  await expect(dialog.getByRole("alert")).toContainText("Couldn't check the report for missing fields.");
  await expect(deliver).toBeEnabled();
  await expectNoHorizontalOverflow(page);

  await page.unroute(fields);
  await dialog.getByRole("button", { name: "Try again" }).click({ delay: 100 });
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(deliver).toBeEnabled();
});
