import type { Page } from "@playwright/test";
import { PEOPLE, seedAdmin, storageFor } from "./env";
import { expect, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Two web servers with the same database: whichever of them somebody's browser ends up
// at, it is one Flawtrail. Needs a second one, so it is skipped without its address:
//
//   FLAWTRAIL_BUILD_DIR=.nuxt-2 pnpm --filter @flawtrail/web dev --port 3001
//   E2E_SECOND_URL=http://localhost:3001 pnpm test:e2e several-servers
//
// What happens when messages get lost or a server dies: test/collab-servers.test.ts.
const SECOND = process.env.E2E_SECOND_URL;
test.skip(!SECOND, "needs a second web server on the same database, in E2E_SECOND_URL");
test.skip(({ isMobile }) => isMobile, "the same on phones; two browsers are enough");

const field = (page: Page, label: string) => page.locator(`.ProseMirror[aria-label="${label}"]`);

test("two people on different servers write one finding and one report together", async ({ page, browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const { id } = (await (await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `On two servers ${Date.now()}`, severity: "low" } })).json()) as { id: string };
  const context = await browser.newContext({ baseURL: SECOND, storageState: storageFor("tester") });
  const other = await context.newPage();
  try {
    // Opened for the first time by both at once.
    const url = `/engagements/${engagementId}/findings/${id}`;
    await Promise.all([page.goto(url), other.goto(url)]);
    await Promise.all([expect(field(page, "Description")).toBeVisible(), expect(field(other, "Description")).toBeVisible()]);

    await field(page, "Description").click();
    await page.keyboard.type("Seen on the first server.");
    // Not toHaveText: the name at somebody's caret counts as text.
    await expect(field(other, "Description")).toContainText("Seen on the first server.");
    await expect(other.locator(".collaboration-carets__label, .collaboration-cursor__label").first()).toBeAttached();
    await field(other, "Impact").click();
    await Promise.all([page.keyboard.type(" And on both."), other.keyboard.type("Typed on the second.")]);
    await expect(field(other, "Description")).toContainText("Seen on the first server. And on both.");
    await expect(field(page, "Impact")).toContainText("Typed on the second.");

    // Facts follow, and whoever reads it on one server gets what was just typed on the other.
    const headers = { origin: SECOND! };
    await other.request.patch(`/api/findings/${id}`, { data: { title: "Renamed on the second" }, headers });
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Renamed on the second");
    await page.keyboard.type(" Last words.");
    await expect(field(other, "Description")).toContainText("Last words.");
    const seen = (await (await other.request.get(`/api/findings/${id}`)).json()) as { presence: { name: string }[] };
    expect(seen.presence).toHaveLength(2);
    await expect.poll(async () => (await (await other.request.get(`/api/findings/${id}`)).text()).split("Seen on the first server.").length - 1).toBe(1);

    const report = `/engagements/${engagementId}/report`;
    await Promise.all([page.goto(report), other.goto(report)]);
    const [here, there] = [page, other].map((p) => p.locator(".ProseMirror[contenteditable=true]").first());
    await expect(here!).toBeVisible();
    await expect(there!).toBeVisible();
    const words = `Together ${Date.now()}`;
    await here!.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(` ${words}`);
    await expect(there!).toContainText(words);
    for (let i = 0; i <= words.length; i++) await page.keyboard.press("Backspace");
    await expect(there!).not.toContainText(words);
  } finally {
    await context.close();
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("signed out on one server is signed out on the other, also in a text that is open", async ({ page, browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const { id } = (await (await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Signed out ${Date.now()}`, severity: "low" } })).json()) as { id: string };
  // A session of its own: the others are used by other tests.
  const password = { email: PEOPLE.tester, password: seedAdmin().password };
  const anon = { cookies: [], origins: [] };
  const context = await browser.newContext({ baseURL: SECOND, storageState: anon });
  const elsewhere = await playwright.request.newContext({ baseURL, storageState: anon, extraHTTPHeaders: { origin: baseURL! } });
  try {
    expect((await context.request.post("/api/auth/login", { data: password, headers: { origin: SECOND! } })).ok()).toBe(true);
    const mine = await context.newPage();
    await mine.goto(`/engagements/${engagementId}/findings/${id}`);
    await field(mine, "Description").click();
    await mine.keyboard.type("Before.");
    await page.goto(`/engagements/${engagementId}/findings/${id}`);
    await expect(field(page, "Description")).toContainText("Before.");

    // The same cookie at the first server.
    const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
    expect((await elsewhere.post("/api/auth/logout", { headers: { cookie } })).ok()).toBe(true);
    await expect(mine.getByText("Offline", { exact: true })).toBeVisible();
    await mine.keyboard.type(" After.");
    await page.waitForTimeout(1500);
    await expect(field(page, "Description")).not.toContainText("After.");
  } finally {
    await context.close();
    await elsewhere.dispose();
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});
