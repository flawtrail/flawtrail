import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Every page loads without errors and fits the screen: the sidebar's pages,
// every tab of an engagement, a finding and a system.
const PAGES: [string, string | RegExp][] = [
  ["/", /^Good (morning|afternoon|evening)/],
  ["/engagements", "Engagements"],
  ["/findings", "Findings"],
  ["/inbox", "Inbox"],
  ["/retests", "Retests"],
  ["/systems", "Systems"],
  ["/customers", "Customers"],
  ["/insights", "Insights"],
  ["/activity", "Audit log"],
  ["/library/templates", "Finding templates"],
  ["/library/checklists", "Checklists"],
  ["/library/snippets", "Snippets"],
  ["/library/components", "Components"],
  ["/library/fields", "Fields"],
  ["/settings", "Organisation and SLAs"],
  ["/settings/people", "People"],
  ["/settings/groups", "Groups"],
  ["/settings/customers", "Customers"],
  ["/settings/agents", "Agents and API keys"],
  ["/settings/vendors", "Consultancies"],
  ["/settings/roles", "Roles"],
  ["/settings/sign-in", "Sign-in"],
  ["/settings/ai", "AI assistant"],
  ["/settings/email", "Email"],
  ["/settings/backups", "Backups"],
  ["/settings/old-engagements", "Old engagements"],
  ["/settings/notifications", "Notifications"],
  ["/settings/account", "Your account"],
  ["/settings/themes", "Report themes"],
];

for (const [path, heading] of PAGES) {
  test(`${path} loads`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
}

const TABS = ["", "/findings", "/triage", "/report", "/scope", "/checklists", "/journal", "/settings"];

test("every tab of an engagement loads", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-014"]!;
  await api.dispose();
  for (const tab of TABS) {
    await page.goto(`/engagements/${id}${tab}`);
    await expect(page.getByRole("heading", { level: 1, name: "Payments API", exact: true }), tab || "overview").toBeVisible();
    await expect(page.getByRole("navigation", { name: "Engagement" }).getByRole("link", { name: /Overview/ })).toBeVisible();
    if (tab !== "/report") await expectNoHorizontalOverflow(page);
  }
});

test("an address with nothing behind it says so, and leads home", async ({ page }) => {
  for (const [path, says] of [["/no-such-page", /The address may be wrong/], ["/settings/themes/no-such-theme", "That theme doesn't exist or was deleted."]] as const) {
    expect((await page.goto(path))!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "There is nothing here" })).toBeVisible();
    await expect(page.getByText(says)).toBeVisible();
    await expect(page).toHaveTitle(/^There is nothing here · /);
    await expectNoHorizontalOverflow(page);
  }
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("link", { name: "To the home page" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Good / })).toBeVisible();
});

test("a finding and a system open from their lists", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-014"]!;
  await api.dispose();
  await page.goto(`/engagements/${id}/findings`);
  await page.getByRole("link", { name: /Any merchant can refund/ }).first().click();
  await expect(page).toHaveURL(/\/findings\/[^/]+$/);
  await expect(page.getByRole("textbox", { name: "Title" }).or(page.getByRole("heading", { name: /Any merchant can refund/ })).first()).toBeVisible();
  await expect(page.locator('.ProseMirror[aria-label="Description"]')).toBeVisible();

  await page.goto("/systems");
  await page.getByRole("link", { name: /Payments API/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /Payments API/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("About says which version runs and where the licence is", async ({ page, isMobile }) => {
  await page.goto("/");
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: /Admin/ }).click();
  await page.getByRole("menuitem", { name: /^About/ }).click();
  const dialog = page.getByRole("dialog", { name: /^About/ });
  await expect(dialog.getByText(/^Version \d+\.\d+\.\d+/)).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Affero/ })).toHaveAttribute("href", /gnu\.org/);
});
