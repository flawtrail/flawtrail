import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

test("the status page shows every service and the job queue", async ({ page, playwright, baseURL }) => {
  await page.goto("/settings/status");
  const database = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Database" }) });
  await expect(database).toContainText("Up");
  await expect(database.getByRole("img", { name: /Last 30 days/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "PDF browser" })).toBeVisible();
  await expect(page.getByText("Failed in 24 hours")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const owner = await apiAs(playwright, baseURL!, "owner");
  for (const path of ["/api/status", "/api/api-reference", "/api/openapi"]) expect((await owner.get(path)).status(), path).toBe(403);
  await owner.dispose();
});

test("a new version is shown in Settings, to administrators only", async ({ page, browser, playwright, baseURL }) => {
  let asked = 0;
  const answer = { version: "9.8.6", possible: true, enabled: true, channel: "stable", checkedAt: new Date().toISOString(), error: "", newer: { version: "9.8.7", url: "https://github.com/owner/name/releases/tag/v9.8.7", published: "2026-12-01T09:00:00.000Z", security: true, trial: "" } };
  await page.route("**/api/settings/update", (route) => (asked++, route.fulfill({ json: answer })));
  await page.goto("/findings");
  await expect(page.getByText("Version 9.8.7 is out")).toHaveCount(0);
  expect(asked, "nothing is asked outside Settings").toBe(0);

  await page.goto("/settings/people");
  const notice = page.getByRole("link", { name: /Version 9.8.7 is out/ }).filter({ visible: true });
  await expect(notice).toContainText("It fixes security vulnerabilities.");
  await expect(notice).toHaveAttribute("href", answer.newer.url);
  await page.goto("/settings/status");
  await expect(page.getByText(/Version 9.8.7 is out, since 1 December 2026/)).toBeVisible();

  // Which versions they hear about is kept for everybody who manages the settings.
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH");
  answer.channel = "beta";
  await page.getByText("Stable and beta").click();
  expect((await (await saved).json()).updateChannel).toBe("beta");
  await expect(page.getByText("Betas are nearly finished, but can still have bugs.")).toBeVisible();
  const admin = await apiAs(playwright, baseURL!, "admin");
  expect((await admin.patch("/api/settings", { data: { updateChannel: "nightly" } })).status()).toBe(400);
  expect((await admin.patch("/api/settings", { data: { updateChannel: "stable" } })).ok()).toBe(true);
  await admin.dispose();
  await expectNoHorizontalOverflow(page);

  // Somebody without the permission isn't told, and the server doesn't answer them.
  const tester = await apiAs(playwright, baseURL!, "tester");
  expect((await tester.get("/api/settings/update")).status()).toBe(403);
  const theirs = await browser.newContext({ baseURL, storageState: await tester.storageState() });
  const other = await theirs.newPage();
  await other.route("**/api/settings/update", (route) => (asked++, route.fulfill({ json: answer })));
  asked = 0;
  await other.goto("/settings/account");
  await hydrated(other);
  await expect(other.getByRole("heading", { name: "Your account" }).first()).toBeVisible();
  await expect(other.getByText("Version 9.8.7 is out")).toHaveCount(0);
  expect(asked).toBe(0);
  await theirs.close();
  await tester.dispose();
});

test("the API reference lists the calls with their fields", async ({ page, request }) => {
  await page.goto("/settings/api-reference");
  const submit = page.locator("#submit-finding");
  await expect(submit).toContainText("/api/v1/engagements/{id}/findings");
  await expect(submit.getByText("cvssVector", { exact: true })).toBeVisible();
  await expect(submit.locator("dt").filter({ hasText: "title" }).first()).toContainText("required");
  await expect(page.locator("#mcp")).toContainText("submit_finding");
  await expectNoHorizontalOverflow(page);

  const doc = await (await request.get("/api/openapi")).json();
  expect(doc.openapi).toBe("3.1.0");
  expect(Object.keys(doc.paths)).toContain("/api/v1/findings/{id}/evidence");
});
