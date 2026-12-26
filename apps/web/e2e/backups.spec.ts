import { existsSync } from "node:fs";
import type { APIRequestContext } from "@playwright/test";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs } from "./helpers";

// The page about backups. What a backup holds, and restoring one, is covered by
// apps/worker/test/backup.test.ts. Without BACKUP_DIR for the worker, as most
// people run this, it says how to set them up.
let admin: APIRequestContext;
test.beforeEach(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
});
test.afterEach(() => admin.dispose());

const read = async () => (await admin.get("/api/settings/backups")).json();
/** The worker writes down what it is set up to do when it starts. */
const worker = async () => test.skip(!(await read()).workerRuns, "no worker runs here");

test("the page says how to set backups up, or how they are doing, and always what the key is for", async ({ page }) => {
  await worker();
  const { plan } = await read();
  await page.goto("/settings/backups");
  await expect(page.getByText("Without SECRETS_KEY a backup is useless")).toBeVisible();
  if (plan.place) {
    await expect(page.getByText(plan.place.label)).toBeVisible();
    await expect(page.getByRole("button", { name: "Back up now" })).toBeEnabled();
    await expect(page.getByText(/backup:restore$/)).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { name: "Set up backups" })).toBeVisible();
    await expect(page.getByText("BACKUP_DIR=")).toBeVisible();
    await expect(page.getByRole("button", { name: "Back up now" })).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
});

test("the button makes one, which the page and the status page show", async ({ page }) => {
  await worker();
  const { plan, busy } = await read();
  test.skip(!plan.place || plan.place.kind !== "folder" || busy, "backups to a folder aren't set up here");
  await page.goto("/settings/backups");
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByText("The backup has started")).toBeVisible();
  await expect.poll(async () => (await read()).busy, { timeout: 30_000 }).toBe(false);
  const { latest } = await read();
  expect(latest[0]).toMatchObject({ status: "done", missing: 0, error: null });
  await expect(page.getByText(latest[0].path)).toBeVisible();
  await expect(page.getByText(/Started by /).first()).toBeVisible();
  if (existsSync(plan.place.label)) expect(existsSync(`${plan.place.label}/${latest[0].path}/contents`)).toBe(true);
  await page.goto("/settings/status");
  await expect(page.getByRole("heading", { name: "Backups" })).toBeVisible();
  await expect(page.getByText(/The last good one was made/)).toBeVisible();
});

test("only administrators get to see them or start one", async ({ playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  expect((await owner.get("/api/settings/backups")).status()).toBe(403);
  expect((await owner.post("/api/settings/backups")).status()).toBe(403);
  await owner.dispose();
  // Never a key or a password, whatever the settings are.
  expect(JSON.stringify(await read())).not.toMatch(/secret_access|postgresql:/i);
});
