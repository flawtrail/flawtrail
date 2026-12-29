import { readFile } from "node:fs/promises";
import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { db, closeDb, there, contains } from "@flawtrail/db";
import { expectUsable } from "./accessible";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// A report by link: made by whoever delivers it, opened by somebody without an account,
// and ended again. The limits and the walls are in test/sharing.test.ts.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const CODE = "PT-26-011";
/** Only this one: whoever runs the tests can have links of their own there. */
const WHO = `Ingrid Solberg ${Date.now()}`;
let admin: APIRequestContext, id: string, was: { reportLinks: boolean; reportLinkDays: number };
const turn = async (reportLinks: boolean) => expect((await admin.patch("/api/settings", { data: { reportLinks } })).ok()).toBe(true);

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  id = (await engagementIds(admin))[CODE]!;
  const { reportLinks, reportLinkDays } = there(await db.OrgSettings.first());
  was = { reportLinks, reportLinkDays };
});
test.afterAll(async () => {
  await db.ReportLink.where({ recipient: WHO }).deleteAndCount();
  await admin.patch("/api/settings", { data: was });
  await admin.dispose();
  await closeDb();
});
/** The list of versions, which may be open since the last time. */
async function versions(page: Page) {
  const button = page.getByRole("button", { name: "Delivered versions" });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
}
/** Somebody who isn't signed in and never was here. */
async function stranger(browser: Browser, address: string) {
  const { viewport, isMobile: mobile, userAgent } = test.info().project.use;
  const context = await browser.newContext({ viewport, isMobile: mobile, userAgent, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (r) => asked.push(`${r.url()} ${r.headers().referer ?? ""}`));
  const answer = await page.goto(address);
  await hydrated(page);
  return { page, asked, answer: answer! };
}

test("nobody can share one until it is turned on in Settings", async ({ page }) => {
  await turn(false);
  await page.goto(`/engagements/${id}/report`);
  await versions(page);
  await expect(page.getByRole("button", { name: "Download version 1.0" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Share by link: version/ })).toHaveCount(0);
  expect((await admin.get(`/api/engagements/${id}/links`)).status()).toBe(404);

  await page.goto("/settings");
  await page.getByText("Allow sharing delivered reports by link").click();
  await page.getByLabel("Maximum link duration").fill("120");
  await expect(page.getByText("Between 1 and 90 days.")).toBeVisible();
  await page.getByLabel("Maximum link duration").fill("30");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  expect((await admin.get(`/api/engagements/${id}/links`)).status()).toBe(200);
});

test("somebody without an account gets that one PDF, until the link is ended", async ({ page, browser }) => {
  await turn(true);
  await page.goto(`/engagements/${id}/report`);
  await versions(page);
  await page.getByRole("button", { name: /^Share by link: version/ }).first().click();
  const dialog = page.getByRole("dialog", { name: /by link$/ });
  await dialog.getByLabel("Recipient").fill(WHO);
  const row = dialog.getByRole("listitem").filter({ hasText: WHO });
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(dialog.locator("code")).toHaveCount(2);
  const [address, password] = await dialog.locator("code").allInnerTexts();
  expect(address).toMatch(/\/shared#[\w-]{43}$/);
  expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/);
  await expect(row.getByText(/^Expires .* Not used yet\.$/)).toBeVisible();

  const { page: outside, asked, answer } = await stranger(browser, address!);
  expect(answer.headers()).toMatchObject({ "referrer-policy": "no-referrer", "x-robots-tag": expect.stringContaining("noindex"), "x-frame-options": "DENY", "cache-control": expect.stringContaining("no-store") });
  await expect(outside.getByRole("heading", { name: "A report has been shared with you" })).toBeVisible();
  await expect(outside.getByText(CODE)).toHaveCount(0);
  await expectNoHorizontalOverflow(outside);
  await outside.getByLabel("Link password").fill("aaaa-bbbb-cccc");
  await outside.getByRole("button", { name: "Download report" }).click();
  await expect(outside.getByText("Wrong password.")).toBeVisible();
  await expectUsable(outside, "/shared after a mistake");
  await outside.getByLabel("Link password").fill(password!);
  const [file] = await Promise.all([outside.waitForEvent("download", { timeout: 90_000 }), outside.getByRole("button", { name: "Download report" }).click()]);
  expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(outside.getByRole("heading", { name: "Downloading the report" })).toBeVisible();
  // What opens the link is in no address that was asked for, and nothing went to another site.
  const secret = address!.split("#")[1]!;
  expect(asked.filter((a) => a.includes(secret) || !a.startsWith(new URL(address!).origin))).toEqual([]);

  await page.reload();
  await versions(page);
  await page.getByRole("button", { name: /^Share by link: version/ }).first().click();
  await expect(row.getByText(/Downloaded once, last /)).toBeVisible();
  await expect(dialog.locator("code")).toHaveCount(0);
  await row.getByRole("button", { name: `Revoke the link for ${WHO}` }).click();
  await expect(page.getByText(`Revoked the link for ${WHO}`)).toBeVisible();
  await expect(row.getByText(/^Revoked /)).toBeVisible();

  await outside.reload();
  await expect(outside.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
  await expect(outside.getByRole("textbox")).toHaveCount(0);
  await outside.context().close();
  const said = await db.ActivityEvent.where({ engagementId: id }).where((e) => contains(e.action, "report_link")).orderBy((e) => e.createdAt.desc()).limit(4).select("action").all();
  expect(said.map((e) => e.action).reverse()).toEqual(["made_report_link", "report_link_refused", "opened_report_link", "ended_report_link"]);
});

test("an address that was never one says the same as one that has ended", async ({ browser, baseURL }) => {
  const { page } = await stranger(browser, `${baseURL}/shared#${"a".repeat(43)}`);
  await expect(page.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
  await expect(page.getByText("It has expired or been revoked, or part of the link is missing.")).toBeVisible();
  // Nothing on the page leads into the app.
  await expect(page.getByRole("link")).toHaveCount(0);
  await page.context().close();
});
