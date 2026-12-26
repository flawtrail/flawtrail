import type { Page } from "@playwright/test";
import { storageFor } from "./env";
import { expect, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Two people in one finding and one report at the same time: text, carets and
// everything around the text arrive without a reload.
test.skip(({ isMobile }) => isMobile, "the same on phones; two browsers are enough");

const field = (page: Page, label: string) => page.locator(`.ProseMirror[aria-label="${label}"]`);

test("two testers write one finding together", async ({ page, browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const { id } = (await (await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Written together ${Date.now()}`, severity: "low" } })).json()) as { id: string };
  const context = await browser.newContext({ baseURL, storageState: storageFor("tester") });
  const other = await context.newPage();
  try {
    const url = `/engagements/${engagementId}/findings/${id}`;
    await Promise.all([page.goto(url), other.goto(url)]);
    await Promise.all([expect(field(page, "Description")).toBeVisible(), expect(field(other, "Description")).toBeVisible()]);

    await field(page, "Description").click();
    await page.keyboard.type("The cache is shared.");
    await expect(field(other, "Description")).toContainText("The cache is shared.");
    // The other sees where the first is writing, and both write at once.
    await expect(other.locator(".collaboration-carets__label, .collaboration-cursor__label").first()).toBeAttached();
    await field(other, "Impact").click();
    await Promise.all([page.keyboard.type(" It leaks readings."), other.keyboard.type("Customers see each other.")]);
    await expect(field(other, "Description")).toContainText("The cache is shared. It leaks readings.");
    await expect(field(page, "Impact")).toContainText("Customers see each other.");

    // Facts, evidence and comments follow too.
    const headers = { origin: baseURL! };
    await other.request.patch(`/api/findings/${id}`, { data: { title: "Renamed by the other", cwe: "524" }, headers });
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Renamed by the other");
    await expect(page.getByText("CWE-524")).toBeVisible();
    await other.request.post(`/api/findings/${id}/evidence`, { data: { kind: "text", caption: "Seen in the cache", body: "HIT" }, headers });
    await expect(page.getByRole("textbox", { name: "Caption" })).toHaveValue("Seen in the cache");

    await other.request.delete(`/api/findings/${id}`, { headers });
    await expect(page).toHaveURL(new RegExp(`/engagements/${engagementId}/findings$`));
  } finally {
    await context.close();
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a new report section appears for everyone", async ({ page, browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const context = await browser.newContext({ baseURL, storageState: storageFor("tester") });
  const other = await context.newPage();
  const title = `Together ${Date.now()}`;
  let section = "";
  try {
    const url = `/engagements/${engagementId}/report`;
    await Promise.all([page.goto(url), other.goto(url)]);
    await Promise.all([expect(page.locator(".ProseMirror").first()).toBeVisible(), expect(other.locator(".ProseMirror").first()).toBeVisible()]);
    section = ((await (await other.request.post(`/api/engagements/${engagementId}/sections`, { data: { title, after: null }, headers: { origin: baseURL! } })).json()) as { id: string }).id;
    await expect(page.getByText(title).first()).toBeAttached();
  } finally {
    await context.close();
    if (section) await admin.delete(`/api/sections/${section}`);
    await admin.dispose();
  }
});
