import { readFile } from "node:fs/promises";
import type { APIRequestContext, Page } from "@playwright/test";
import { db, and, closeDb, count, there } from "@flawtrail/db";
import { storageFor } from "./env";
import { expect, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Passwords on PDFs: from the setting to a file that asks for one. What is in the file
// and who may do what is in test/sharing.test.ts.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const CODE = "PT-26-011";
let admin: APIRequestContext, id: string, was: string;
const mode = async (pdfPasswords: string) => expect((await admin.patch("/api/settings", { data: { pdfPasswords } })).ok()).toBe(true);

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  id = (await engagementIds(admin))[CODE]!;
  was = (there(await db.OrgSettings.first())).pdfPasswords;
});
test.afterAll(async () => {
  await mode(was);
  there(await db.Engagement.where({ id }).updateFirst({ pdfProtected: false }));
  await db.PdfPassword.where({ engagementId: id }).deleteAndCount();
  await admin.dispose();
  await closeDb();
});

/** What pdf.js says about a file: its first words, or that it wants another password. */
async function opens(file: Buffer, password?: string): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(file), password, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const words = await Promise.all([1, 2, 3].map(async (n) => (await (await pdf.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ")));
    return words.join(" ");
  } catch (e) {
    return (e as Error).name;
  } finally {
    await task.destroy();
  }
}
const shown = (page: Page) => page.locator("p.select-all").first();
async function download(page: Page) {
  const button = page.getByRole("button", { name: isMobile(page) ? "More report actions" : "Download the current report" });
  await button.click();
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByRole("menuitem", { name: isMobile(page) ? "Download PDF" : "PDF" }).click()]);
  return readFile(await file.path());
}

test("the setting says what it does, and which roles get Word files without a password", async ({ page }) => {
  await mode("choose");
  await page.goto("/settings");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "PDF passwords" }) });
  await expect(section.getByText("The engagement lead turns it on in the engagement's settings.")).toBeVisible();
  await expect(section.getByText(/Word files have no password\. These roles can download reports as Word: /)).toBeVisible();
  await section.getByText("Never", { exact: true }).click();
  await expect(section.getByText("PDFs open without a password.")).toBeVisible();
  await expect(section.getByText(/Word files have no password/)).toHaveCount(0);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  await page.goto(`/engagements/${id}/settings`);
  await expect(page.getByRole("heading", { name: "Delete engagement" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "PDF password" })).toHaveCount(0);
});

test("whoever leads an engagement turns it on, and its PDF asks for the password", async ({ page }) => {
  await mode("choose");
  await page.goto(`/engagements/${id}/settings`);
  const section = page.locator("section", { has: page.getByRole("heading", { name: "PDF password" }) });
  await section.getByText("Protect PDFs with a password").click();
  await expect(page.getByText("PDF password turned on")).toBeVisible();
  await section.getByRole("button", { name: "Show password" }).click();
  const made = (await shown(page).innerText()).trim();
  expect(made).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);

  await section.getByRole("button", { name: "Set your own" }).click();
  const own = section.getByLabel("Custom password");
  await own.fill("customer portal!");
  await expect(section.getByText(/^This is too close to a common password/)).toBeVisible();
  await expect(section.getByRole("button", { name: "Use this password" })).toBeDisabled();
  await own.fill("lantern-gravel-otter");
  await section.getByRole("button", { name: "Use this password" }).click();
  await expect(page.getByText("Password changed")).toBeVisible();
  await section.getByRole("button", { name: "Show password" }).click();
  await expect(shown(page)).toHaveText("lantern-gravel-otter");

  await page.goto(`/engagements/${id}/report`);
  const file = await download(page);
  await expect(page.getByRole("button", { name: "Copy password" })).toBeVisible();
  expect(await opens(file)).toBe("PasswordException");
  expect(await opens(file, made)).toBe("PasswordException");
  expect(await opens(file, "lantern-gravel-otter")).toContain("Customer portal");
});

test("where the organisation always wants one, nobody can turn it off", async ({ page }) => {
  await mode("always");
  await page.goto(`/engagements/${id}/settings`);
  await expect(page.getByText("Your organisation requires a password on every PDF.")).toBeVisible();
  await expect(page.getByText("Protect PDFs with a password")).toHaveCount(0);
  expect((await admin.put(`/api/engagements/${id}/pdf-password`, { data: { on: false } })).status()).toBe(409);
});

test.describe("as a system owner", () => {
  test.use({ storageState: storageFor("owner") });
  test("the password stands next to the delivered report", async ({ page }) => {
    await mode("always");
    await page.goto(`/engagements/${id}/report`);
    await page.getByRole("button", { name: "Show password" }).first().click();
    const password = (await shown(page).innerText()).trim();
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByRole("button", { name: "Download PDF" }).first().click()]);
    const data = await readFile(await file.path());
    expect(await opens(data)).toBe("PasswordException");
    expect(await opens(data, password)).toContain("Customer portal");
    // They can read it, and that is written down. Changing it isn't theirs.
    expect((await page.request.put(`/api/engagements/${id}/pdf-password`, { data: { on: false } })).status()).toBe(404);
    expect(await count(db.ActivityEvent.where((a) => and(a.engagementId.eq(id), a.action.eq("read_pdf_password"), a.actor.some({ email: "maria.haugen@nordlys.example" }))))).toBeGreaterThan(0);
  });
});
