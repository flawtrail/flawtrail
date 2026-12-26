import { readFile } from "node:fs/promises";
import type { APIRequestContext } from "@playwright/test";
import { openZip } from "@flawtrail/core/unzip";
import { prisma } from "@flawtrail/db";
import { expect, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// The letter a customer can show to others: off until somebody turns it on, for
// whoever may deliver the report, and without a word about any finding.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

let admin: APIRequestContext, ids: Record<string, string>, was: boolean;
const turn = async (customerLetter: boolean) => expect((await admin.patch("/api/settings", { data: { customerLetter } })).ok()).toBe(true);

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  ids = await engagementIds(admin);
  was = (await prisma.orgSettings.findFirstOrThrow()).customerLetter;
});
test.afterAll(async () => {
  await turn(was);
  await prisma.engagement.updateMany({ where: { code: "FJELL-26-001" }, data: { letter: { to: "", counts: true, note: "" } } });
  await admin.dispose();
  await prisma.$disconnect();
});

test("nobody sees it until it is turned on in Settings", async ({ page }) => {
  await turn(false);
  expect((await admin.get(`/api/engagements/${ids["PT-26-011"]}/letter`)).status()).toBe(404);
  expect((await admin.post(`/api/engagements/${ids["PT-26-011"]}/letter`, { data: { format: "pdf", to: "" } })).status()).toBe(404);
  await page.goto(`/engagements/${ids["PT-26-011"]}/report`);
  await page.getByRole("button", { name: "More report actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Open print view" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Customer letter…" })).toHaveCount(0);

  await page.goto("/settings");
  await page.getByText("Reports can have a customer letter").click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  expect((await admin.get(`/api/engagements/${ids["PT-26-011"]}/letter`)).status()).toBe(200);
});

test("only whoever may deliver the report makes it, and only after a delivery", async ({ playwright, baseURL }) => {
  await turn(true);
  // The report of this one is still being written.
  expect((await admin.get(`/api/engagements/${ids["PT-26-014"]}/letter`)).status()).toBe(409);
  for (const who of ["owner", "consultant"] as const) {
    const api = await apiAs(playwright, baseURL!, who);
    for (const r of [await api.get(`/api/engagements/${ids["PT-26-011"]}/letter`), await api.post(`/api/engagements/${ids["PT-26-011"]}/letter`, { data: { format: "pdf", to: "" } })]) expect([403, 404], who).toContain(r.status());
    expect([403, 404]).toContain((await api.get(`/api/print/${ids["PT-26-011"]}?letter=1`)).status());
    await api.dispose();
  }
});

test("shows the letter while it is written, and makes it as a file", async ({ page }) => {
  await turn(true);
  await page.goto(`/engagements/${ids["FJELL-26-001"]}/report`);
  await page.getByRole("button", { name: "More report actions" }).click();
  await page.getByRole("menuitem", { name: "Customer letter…" }).click();
  const dialog = page.getByRole("dialog", { name: "Customer letter" });
  const letter = dialog.locator(".sk-page");
  await expect(letter).toContainText("has carried out a penetration test for Fjellnett");
  await expect(letter).toContainText("The test led to 3 findings.");
  await expect(dialog.getByText("2 findings are still open, and the letter says so.")).toBeVisible();

  await dialog.getByLabel("Addressed to").fill("Skarvbanken");
  await dialog.getByLabel("Something to add").fill("Only the pages for customers were tested.");
  await dialog.getByText("Say how many findings there are").click();
  await expect(letter).toContainText("Skarvbanken");
  await expect(letter).toContainText("Only the pages for customers were tested.");
  await expect(letter).not.toContainText("3 findings");

  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), dialog.getByRole("button", { name: "Download as Word" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^FJELL-26-001.* letter\.docx$/);
  const parts = await openZip(new Blob([new Uint8Array(await readFile(await file.path()))]), "The Word file");
  const text = Buffer.from(await parts.find((p) => p.path === "word/document.xml")!.read()).toString("utf8").replace(/<[^>]+>/g, "");
  for (const s of ["Skarvbanken", "Only the pages for customers were tested.", "Fjellnett"]) expect(text).toContain(s);
  const findings = await prisma.finding.findMany({ where: { engagementId: ids["FJELL-26-001"]! }, select: { title: true } });
  expect(findings).toHaveLength(3);
  for (const f of findings) expect(text).not.toContain(f.title);

  const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), dialog.getByRole("button", { name: "Download PDF" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/ letter\.pdf$/);
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe("%PDF-");

  // What was chosen is there the next time.
  await page.reload();
  await page.getByRole("button", { name: "More report actions" }).click();
  await page.getByRole("menuitem", { name: "Customer letter…" }).click();
  await expect(dialog.getByLabel("Addressed to")).toHaveValue("Skarvbanken");
  if (isMobile(page)) await expect(dialog.getByRole("button", { name: "Close" })).toHaveCount(1);
});
