import type { APIRequestContext } from "@playwright/test";
import { CATALOG_URL, publish } from "./catalog";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";
import { pluginFile, remove } from "./plugin-helpers";

// New versions of plugins, from the signed list: people see that they are
// there, get them without a new Flawtrail, and keep what they have when a
// version needs a newer one.

test.skip(() => process.env.PLUGIN_CATALOG_URL !== CATALOG_URL, "The server has to read the list from e2e/catalog.ts (PLUGIN_CATALOG_URL).");

const ID = "e2e-updates";
const version = (v: string, minFlawtrail?: string) => pluginFile({ id: ID, name: "E2E Harbour", version: v, minFlawtrail }, "{}");
const first = { text: version("1.0.0") };
const second = { text: version("1.1.0"), notes: "Counts boats too." };
const later = { text: version("1.2.0", "99.0.0"), notes: "Counts planes." };

let admin: APIRequestContext;
const plugins = async () => (await admin.get("/api/plugins")).json();
async function list(...files: Parameters<typeof publish>[0]) {
  publish(files);
  expect((await admin.post("/api/plugins/refresh")).ok()).toBe(true);
  expect((await plugins()).catalog).toMatchObject({ on: true, missing: "", error: "" });
}
const readList = async (catalog: boolean) => expect((await admin.patch("/api/plugins/policy", { data: { catalog } })).ok()).toBe(true);

test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
});
test.beforeEach(async () => {
  await remove(admin, ID);
  await list(first);
  const sha256 = (await plugins()).available.find((a: { id: string }) => a.id === ID).newest.sha256;
  const r = await admin.post("/api/plugins", { data: { choice: { source: "catalog", id: ID, sha256 }, approved: { permissions: [], hosts: [], tools: [] } } });
  expect(r.ok(), await r.text()).toBe(true);
});
test.afterAll(async () => {
  // Also runs when all of it was skipped.
  if (!admin) return;
  await remove(admin, ID);
  await readList(true);
  publish([]);
  await admin.post("/api/plugins/refresh");
  await admin.dispose();
});

test("a newer version shows in the menu, and is there once somebody allows it", async ({ page, isMobile }) => {
  await list(first, second, later);
  const waiting: { id: string }[] = await (await admin.get("/api/plugins/updates")).json();
  expect(waiting).toContainEqual({ id: ID, version: "1.1.0" });

  await page.goto("/settings/plugins");
  const row = page.getByRole("row").filter({ hasText: "E2E Harbour" });
  await expect(row).toContainText("1.2.0 needs Flawtrail 99.0.0");
  if (!isMobile) for (const menu of ["Main", "Settings"]) await expect(page.getByRole("navigation", { name: menu }).getByRole("link", { name: `${waiting.length} plugin` })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await row.getByRole("button", { name: "Update to 1.1.0" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Counts boats too.");
  await dialog.getByRole("button", { name: /^Allow/ }).click();
  await expect(row).toContainText("1.1.0,");
  await expect(row.getByRole("button", { name: "Update to 1.1.0" })).toHaveCount(0);
  await expect(row).toContainText("1.2.0 needs Flawtrail 99.0.0");
  expect(await (await admin.get("/api/plugins/updates")).json()).not.toContainEqual(expect.objectContaining({ id: ID }));
});

test("the plugin's own page says what is new, and what waits for a newer Flawtrail", async ({ page }) => {
  await list(first, second, later);
  await page.goto(`/settings/plugins/${ID}`);
  const news = page.getByRole("region", { name: "Newer versions" });
  await expect(news).toContainText("Counts boats too.");
  await expect(news).toContainText("Version 1.2.0 needs Flawtrail 99.0.0");
  await expectNoHorizontalOverflow(page);
  await news.getByRole("link", { name: "Update to 1.1.0" }).click();
  await expect(page.getByRole("dialog")).toContainText("Counts boats too.");
});

test("the list can be turned off, and then nothing is asked or offered", async ({ page }) => {
  await list(first, second);
  await page.goto("/settings/plugins?tab=sources");
  const look = page.getByRole("checkbox", { name: "Check for new versions automatically" });
  await expect(look).toBeChecked();
  try {
    await page.getByText("Check for new versions automatically", { exact: true }).click();
    await expect(look).not.toBeChecked();
    await expect.poll(async () => (await plugins()).catalog.on).toBe(false);
    expect(await (await admin.get("/api/plugins/updates")).json()).not.toContainEqual(expect.objectContaining({ id: ID }));
    expect((await (await admin.get("/api/themes/market")).json()).on).toBe(false);
    await page.reload();
    await expect(look).not.toBeChecked();
    // Back on, it is read again at once: what was published meanwhile is there.
    publish([first, second, { text: version("1.1.1") }]);
    await page.getByText("Check for new versions automatically", { exact: true }).click();
    await expect.poll(async () => (await (await admin.get("/api/plugins/updates")).json()) as object[]).toContainEqual({ id: ID, version: "1.1.1" });
  } finally {
    await readList(true);
  }
});
