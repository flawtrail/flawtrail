import type { APIRequestContext, Page } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// Locking an old engagement away with a passphrase and opening it again, and the time after
// which parts of one are deleted. That nothing is lost on the way is in the worker's tests
// (apps/worker/test/lock.test.ts), who may do what in test/locking.test.ts.

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

const stamp = Date.now();
const TITLE = `Old portal (e2e ${stamp})`;
const SECRET = `Anyone can read invoice ${stamp}`;
const WHY = "The contract ended";
let admin: APIRequestContext, id: string, code: string, finding: string, passphrase: string, before: unknown, org: { cleanUpMonths: number; cleanUpWhat: string[] };
const post = async (url: string, data: object) => {
  const r = await admin.post(url, { data });
  expect(r.ok(), `${url}: ${await r.text()}`).toBe(true);
  return (await r.json()) as { id: string; code: string };
};
const whole = async () => {
  const [f, notes] = await Promise.all([admin.get(`/api/findings/${finding}`), admin.get(`/api/engagements/${id}/notes`)]);
  expect(f.ok() && notes.ok()).toBe(true);
  // Who looks at it right now is no part of it.
  return { finding: { ...(await f.json()), presence: [] }, notes: await notes.json() };
};
/** The worker takes a few seconds to begin, and so does the page to hear of it. */
const SOON = { timeout: 90_000 };

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  const system = await prisma.system.findFirstOrThrow({ where: { customerId: null, owners: { some: { user: { email: "maria.haugen@nordlys.example" } } } } });
  ({ id, code } = await post("/api/engagements", { title: TITLE, type: "web_app", systemIds: [system.id] }));
  finding = (await post(`/api/engagements/${id}/findings`, { title: SECRET, severity: "high", systemId: system.id })).id;
  await post(`/api/findings/${finding}/evidence`, { kind: "text", caption: "The reply", body: "200 OK, and it is somebody else's" });
  await post(`/api/engagements/${id}/notes`, { title: "First day", body: "They have two portals." });
  // As if it were delivered: the PDF of a delivery is another spec's.
  const at = new Date();
  await prisma.finding.update({ where: { id: finding }, data: { state: "ready", releasedAt: at, status: "open" } });
  await prisma.engagement.update({ where: { id }, data: { status: "delivered", deliveredAt: at } });
  before = await whole();
  const { cleanUpMonths, cleanUpWhat } = await prisma.orgSettings.findFirstOrThrow();
  org = { cleanUpMonths, cleanUpWhat };
});
test.afterAll(async () => {
  await admin.patch("/api/settings", { data: org });
  await prisma.engagement.deleteMany({ where: { id } });
  await admin.dispose();
  await prisma.$disconnect();
});

async function unlock(page: Page, how: string, typed: string) {
  await page.getByRole("button", { name: "Unlock" }).click();
  const dialog = page.getByRole("dialog", { name: `Unlock ${code}` });
  await dialog.getByText(how, { exact: true }).click();
  await dialog.getByRole("textbox", { name: "Passphrase" }).fill(typed);
  return dialog;
}

test("locking away says what it means, and nothing goes before the passphrase is typed back", async ({ page }) => {
  await page.goto(`/engagements/${id}`);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /^Lock away/ }).click();
  const dialog = page.getByRole("dialog", { name: `Lock ${code} away` });
  await expect(dialog.getByText("Only the passphrase opens it again.")).toBeVisible();
  await expect(dialog.getByText("One finding is still open")).toBeVisible();
  const make = dialog.getByRole("button", { name: "Make the passphrase" });
  await expect(make).toBeDisabled();
  await dialog.getByText("Lock it away with 1 open finding").click();
  await dialog.getByLabel("Why").fill(WHY);
  await expectNoHorizontalOverflow(page);
  await make.click();

  passphrase = await dialog.locator("code").innerText();
  expect(passphrase).toMatch(/^[a-z2-9]{5}(-[a-z2-9]{5}){6}$/);
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "I have kept it" }).click();
  const field = dialog.getByLabel("The whole passphrase, from where you keep it now");
  const lock = dialog.getByRole("button", { name: "Lock it away" });
  await field.fill(passphrase.slice(0, 20));
  await expect(lock).toBeDisabled();
  await field.fill(passphrase.slice(1) + passphrase[0]);
  await expect(dialog.getByText(/^Group 1, /)).toBeVisible();
  await expect(lock).toBeDisabled();
  expect(await prisma.engagement.findUniqueOrThrow({ where: { id } })).toMatchObject({ lock: "" });

  await field.fill(passphrase.toUpperCase().replaceAll("-", " "));
  await lock.click();
  await expect(page.getByText("This engagement is being locked away, so nobody can change it.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Locked away" })).toBeVisible(SOON);
  await expect(page.getByText(WHY)).toBeVisible();
  await expect(page.getByText("1 finding", { exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Engagement", exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  expect(await prisma.finding.count({ where: { engagementId: id } })).toBe(0);
});

test("whatever leads to it says that it is locked away", async ({ page, browser }) => {
  for (const path of [`/engagements/${id}/findings/${finding}`, `/engagements/${id}/report`, `/engagements/${id}/journal`, `/findings/${finding}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Locked away" }), path).toBeVisible();
    await expect(page.getByText(SECRET)).toHaveCount(0);
  }
  await expect(page).toHaveURL(new RegExp(`/engagements/${id}$`));
  expect((await admin.get(`/api/findings/${finding}`)).status()).toBe(423);

  await page.goto("/engagements?status=all");
  await page.getByLabel("Search engagements").fill(code);
  await expect(page.getByRole("row", { name: new RegExp(TITLE.replace(/[()]/g, "\\$&")) }).getByText("Locked away")).toBeVisible();
  if (!isMobile(page)) {
    await page.goto("/");
    await page.keyboard.press("Control+k");
    await page.keyboard.type(`${code}-F01`);
    await expect(page.getByRole("option", { name: new RegExp(`${code}.*Locked away`) })).toBeVisible();
  }

  // Whoever got the report hears that it is locked, and no more.
  const context = await browser.newContext({ storageState: storageFor("owner"), viewport: page.viewportSize() });
  const owner = await context.newPage();
  await owner.goto(`/findings/${finding}`);
  await expect(owner.getByRole("heading", { name: "Locked away" })).toBeVisible();
  await expect(owner.getByText("Ask whoever tested it for you if you need something from it.")).toBeVisible();
  await expect(owner.getByText(WHY)).toHaveCount(0);
  await expect(owner.getByRole("button", { name: "Unlock" })).toHaveCount(0);
  await context.close();
});

test("the passphrase opens it for a day, and then for good, as it was", async ({ page }) => {
  await page.goto(`/engagements/${id}`);
  // Right letters, wrong passphrase: the first group of another one.
  const dialog = await unlock(page, "To read, for 24 hours", passphrase);
  await dialog.getByRole("textbox", { name: "Passphrase" }).fill(`${passphrase[0] === "a" ? "b" : "a"}${passphrase.slice(1)}`);
  await expect(dialog.getByText(/^Group 1, /)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Unlock" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Passphrase" }).fill(passphrase);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText(/^Open for reading until /)).toBeVisible(SOON);
  await expectNoHorizontalOverflow(page);
  await page.goto(`/engagements/${id}/findings/${finding}`);
  await expect(page.getByText(SECRET).first()).toBeVisible();
  expect((await admin.patch(`/api/findings/${finding}`, { data: { title: "Something else" } })).status()).toBe(403);

  for (const tab of ["", "/findings", "/triage", "/report", "/paths", "/scope", "/checklists", "/journal", "/settings"]) {
    await page.goto(`/engagements/${id}${tab}`);
    await expect(page.getByText(/^Open for reading until /), tab).toBeVisible();
  }

  await page.getByRole("button", { name: "Lock it now" }).click();
  await expect(page.getByRole("heading", { name: "Locked away" })).toBeVisible(SOON);
  await (await unlock(page, "For good", passphrase)).getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("navigation", { name: "Engagement", exact: true })).toBeVisible(SOON);
  await expect(page.getByText(/^Open for reading until /)).toHaveCount(0);
  expect(await whole()).toEqual(before);
});

test("a time after which evidence is deleted, and one engagement that is kept longer", async ({ page }) => {
  await prisma.engagement.update({ where: { id }, data: { deliveredAt: new Date(Date.now() - 900 * 86_400_000) } });
  await page.goto("/settings/old-engagements");
  const form = page.locator("section", { has: page.getByRole("heading", { name: "Delete after a time" }) });
  const on = form.getByText("Delete parts of old engagements automatically");
  if (!org.cleanUpMonths) await on.click();
  await form.getByLabel("Months after the report was delivered").fill("24");
  await expect(form.getByText(/The first is deleted 30 days after you save this at the earliest\./)).toBeVisible();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  const row = page.locator(`[id="${id}"]`);
  await expect(row.getByText("Evidence", { exact: true })).toBeVisible();
  await expect(row.getByText("Not yet")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await row.getByRole("button", { name: "Keep longer" }).click();
  const dialog = page.getByRole("dialog", { name: `Keep ${code} longer` });
  await expect(dialog.getByRole("button", { name: "Keep it" })).toBeDisabled();
  await dialog.getByLabel("Why").fill("There is a dispute");
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(row.getByText("Kept longer: There is a dispute")).toBeVisible();
  // Nothing was deleted by any of this.
  expect(await prisma.evidence.count({ where: { finding: { engagementId: id } } })).toBe(1);

  await on.click();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(row).toHaveCount(0);
});
