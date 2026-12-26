import type { APIRequestContext } from "@playwright/test";
import { docPlainText, type DocNode } from "@flawtrail/core";
import { prisma } from "@flawtrail/db";
import { expect, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// The same problem in an earlier engagement: seen while a finding is written, its
// text used again, and never shown to somebody who can't open that engagement.

test.describe.configure({ mode: "serial" });

let admin: APIRequestContext, ids: Record<string, string>;
const made: string[] = [];
const text = (doc: unknown) => docPlainText(doc as DocNode | null);
const similar = async (api: APIRequestContext, engagement: string, title: string) => ((await (await api.get(`/api/engagements/${engagement}/findings/similar`, { params: { title } })).json()) as { items: { id: string; title: string }[] }).items;
async function finding(title: string, data: object = {}) {
  const r = await admin.post(`/api/engagements/${ids["PT-26-016"]}/findings`, { data: { title, severity: "medium", ...data } });
  expect(r.ok(), await r.text()).toBe(true);
  const { id } = (await r.json()) as { id: string };
  made.push(id);
  return id;
}

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  ids = await engagementIds(admin);
});
test.afterAll(async () => {
  for (const id of made) await admin.delete(`/api/findings/${id}`);
  await admin.dispose();
  await prisma.$disconnect();
});

test("a new finding starts with the text of an earlier one", async ({ page }) => {
  await page.goto(`/engagements/${ids["PT-26-016"]}/findings`);
  await page.getByRole("button", { name: /^New finding/ }).first().click();
  await page.getByRole("menuitem", { name: /Blank finding/ }).click();
  const dialog = page.getByRole("dialog", { name: "New finding" });
  await dialog.getByLabel("Title").fill("Stored XSS in the message to the customer");
  const before = dialog.getByRole("region", { name: "Found before" });
  await expect(before.getByRole("link", { name: "Stored cross-site scripting in the delivery note" })).toBeVisible();
  await expect(before).toContainText("PT-26-011-F02, Customer portal");
  await before.getByRole("button", { name: "Use its text" }).first().click();
  await expect(before).toContainText("The new finding starts with its description, impact and recommendation.");
  await dialog.getByRole("button", { name: "Create finding" }).click();
  await page.waitForURL(/\/findings\/\w+$/);
  const id = page.url().split("/").pop()!;
  made.push(id);

  const earlier = await prisma.finding.findFirstOrThrow({ where: { title: "Stored cross-site scripting in the delivery note" } });
  const now = await prisma.finding.findUniqueOrThrow({ where: { id } });
  for (const k of ["description", "impact", "recommendation"] as const) expect(text(now[k]), k).toBe(text(earlier[k]));
  expect(now.cwe).toBe(earlier.cwe);
  // The rest is of the test it comes from.
  expect(text(now.steps)).toBe("");
  expect(now).toMatchObject({ affected: [], severity: "medium", templateId: null });
  await expect(page.getByRole("region", { name: "Found before" }).getByRole("link", { name: earlier.title })).toBeVisible();
});

test("says when a problem that was fixed is back, and fills only what is empty", async ({ page }) => {
  const earlier = await prisma.finding.findFirstOrThrow({ where: { title: "Session cookie without the SameSite attribute" } });
  // The same system, in a test of its own.
  const own = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "What I wrote myself." }] }] };
  const id = await finding("The session cookie has no SameSite attribute", { description: own });
  await prisma.finding.update({ where: { id }, data: { systemId: earlier.systemId } });

  await page.goto(`/engagements/${ids["PT-26-016"]}/findings/${id}`);
  const before = page.getByRole("region", { name: "Found before" });
  await expect(before).toContainText(/Fixed \d+ \w+ \d{4}, and here again/);
  // Part of the page from the start, so nothing below it moves while someone reaches for a button.
  expect(await (await page.request.get(page.url())).text()).toContain("Found before");
  await before.getByRole("listitem").filter({ hasText: earlier.title }).getByRole("button", { name: "Use its text" }).click();
  await expect(page.getByText("Filled in the impact and recommendation")).toBeVisible();
  // In the open editor, without loading the page again.
  await expect(page.getByRole("textbox", { name: "Recommendation" })).toContainText(/SameSite/);
  await expect(page.getByRole("textbox", { name: "Description" })).toHaveText("What I wrote myself.");
  await expect(before.getByRole("button", { name: "Use its text" })).toHaveCount(0);
  expect((await admin.post(`/api/findings/${id}/reuse`, { data: { from: earlier.id } })).status()).toBe(409);

  // Whoever reads the activity may not know of the other engagement.
  const said = await prisma.activityEvent.findFirstOrThrow({ where: { findingId: id, action: "reused_text" } });
  expect(JSON.stringify(said.metadata)).not.toContain(earlier.title);
});

test("somebody who can't open the earlier engagement never hears of it", async ({ playwright, baseURL }) => {
  test.skip(test.info().project.name === "mobile", "The API is the same on a phone");
  const title = "Invoices of other customers can be read";
  expect((await similar(admin, ids["PT-26-014"]!, title)).map((f) => f.title)).toContain("Invoices of other customers readable by changing the invoice id");
  const lars = await apiAs(playwright, baseURL!, "consultant");
  const may = ((await (await lars.get("/api/engagements?status=all")).json()) as { items: { code: string }[] }).items.map((e) => e.code);
  expect(may).toContain("PT-26-014");
  expect(may).not.toContain("PT-26-011");
  expect(await similar(lars, ids["PT-26-014"]!, title)).toEqual([]);
  const hidden = await prisma.finding.findFirstOrThrow({ where: { title: "Invoices of other customers readable by changing the invoice id" } });
  const r = await lars.post(`/api/engagements/${ids["PT-26-014"]}/findings`, { data: { title, severity: "medium", earlierId: hidden.id } });
  expect(r.status()).toBe(400);
  expect((await lars.get(`/api/engagements/${ids["PT-26-011"]}/findings/similar`, { params: { title } })).status()).toBe(404);

  // Owners see their findings, and nothing of who else had the same.
  const maria = await apiAs(playwright, baseURL!, "owner");
  expect((await maria.get(`/api/findings/${hidden.id}/similar`)).status()).toBe(404);
  await Promise.all([lars.dispose(), maria.dispose()]);
});
