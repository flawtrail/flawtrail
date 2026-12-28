import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// A public demo (docs/OPERATIONS.md): anybody walks in, works, and can't do harm. Needs
// one on a database of its own, so it is skipped without its address:
//
//   DEMO=true DATABASE_URL=…/flawtrail_demo pnpm db:setup
//   DEMO=true DATABASE_URL=…/flawtrail_demo NUXT_PUBLIC_ORIGIN=http://localhost:3002 pnpm dev --port 3002
//   E2E_DEMO_URL=http://localhost:3002 pnpm test:e2e demo
//
// Which routes are off: test/demo.test.ts. How it starts over: apps/worker/test/demo.test.ts.
const DEMO = process.env.E2E_DEMO_URL;
test.skip(!DEMO, "needs a public demo, in E2E_DEMO_URL");
test.use({ baseURL: DEMO, storageState: { cookies: [], origins: [] } });

async function enter(page: Page, role: string) {
  await page.getByRole("button", { name: new RegExp(`^${role}`) }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("a visitor chooses who to be, comes where the link went, and can be somebody else", async ({ page }) => {
  await page.goto("/engagements");
  await expect(page.getByRole("heading", { name: "Choose a person to sign in as" })).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await enter(page, "Security lead");
  await expect(page).toHaveURL(/\/engagements$/);
  await expect(page.getByText("PT-26-016").first()).toBeVisible();

  await page.getByRole("link", { name: "Switch person" }).click();
  await enter(page, "Customer contact");
  await page.goto("/engagements");
  await expect(page.getByText("FJELL-26-001").first()).toBeVisible();
  await expect(page.getByText("PT-26-016")).toHaveCount(0);
});

test("a pentester writes a finding with evidence, and the lead makes the report", async ({ page, isMobile }) => {
  test.skip(isMobile, "the same on phones");
  await page.goto("/login");
  await enter(page, "Pentester");
  const list = (await (await page.request.get("/api/engagements")).json()) as { items: { id: string; code: string }[] };
  const engagement = list.items.find((e) => e.code === "PT-26-016")!.id;
  const title = `Written in the demo ${Date.now()}`;
  await page.goto(`/engagements/${engagement}/findings`);
  await page.getByRole("button", { name: "New finding" }).first().click();
  await expect(page.getByRole("menuitem", { name: /Import from files/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /Blank finding/ }).click();
  await page.getByRole("dialog").getByLabel("Title").fill(title);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/findings\/\w+/);
  const text = page.locator('.ProseMirror[aria-label="Description"]');
  await text.click();
  await page.keyboard.type("Anybody can read it.");
  const id = page.url().split("/").at(-1)!.split("?")[0];
  await expect.poll(async () => (await page.request.get(`/api/findings/${id}`)).text()).toContain("Anybody can read it.");

  await page.getByRole("link", { name: "Switch person" }).click();
  await enter(page, "Security lead");
  const asked = await page.request.post(`/api/engagements/${engagement}/report/file`, { data: { format: "pdf", drafts: true }, headers: { origin: DEMO! } });
  expect(asked.ok(), await asked.text()).toBe(true);
  const { jobId } = (await asked.json()) as { jobId: string };
  await expect.poll(async () => ((await (await page.request.get(`/api/jobs/${jobId}`)).json()) as { status: string }).status, { timeout: 45_000 }).toBe("done");
});

test("what agents reported and some plugins are there, to use but not to set up", async ({ page, isMobile }) => {
  test.skip(isMobile, "the same on phones");
  await page.goto("/login");
  await enter(page, "Security lead");
  const list = (await (await page.request.get("/api/engagements")).json()) as { items: { id: string; code: string }[] };
  const engagement = list.items.find((e) => e.code === "PT-26-016")!.id;
  await page.goto(`/engagements/${engagement}/findings`);
  await expect(page.getByText("Recon agent").first()).toBeVisible();

  // They are put in just after a demo is filled.
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("link", { name: "Planning" })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 40_000 });
  await page.getByRole("link", { name: "Planning" }).click();
  await expect(page.frameLocator("iframe").getByText("PT-26-016").first()).toBeVisible();
  for (const [method, path] of [["POST", "/api/plugins"], ["PATCH", "/api/plugins/planner"], ["DELETE", "/api/plugins/planner"]] as const)
    expect((await page.request.fetch(path, { method, headers: { origin: DEMO! }, data: {} })).status(), `${method} ${path}`).toBe(403);

  // Uploads are off, and the menu says so before somebody has picked a file.
  const { items } = (await (await page.request.get(`/api/engagements/${engagement}/findings`)).json()) as { items: { id: string }[] };
  await page.goto(`/engagements/${engagement}/findings/${items[0]!.id}`);
  await page.getByRole("region", { name: "Evidence" }).getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("menuitem", { name: /Screenshot or file/ })).toBeDisabled();
  await page.keyboard.press("Escape");

  // The planner is for those who plan.
  await page.getByRole("link", { name: "Switch person" }).click();
  await enter(page, "Customer contact");
  await expect(page.getByRole("link", { name: "Planning" })).toHaveCount(0);
  await page.goto("/engagements");
  await page.getByText("FJELL-26-001").first().click();
  await expect(page).toHaveURL(/\/engagements\/\w+/);
  await page.goto(`${page.url().split("?")[0]}/report`);
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
  const word = await page.request.post(`/api${new URL(page.url()).pathname}/file`, { headers: { origin: DEMO! }, data: { format: "docx", version: 1 } });
  expect(word.status()).toBe(403);
});

test("what could do harm is off, and it says so", async ({ page }) => {
  await page.goto("/login");
  await enter(page, "Security lead");
  const headers = { origin: DEMO! };
  for (const [method, path] of [["POST", "/api/users"], ["PATCH", "/api/settings"], ["POST", "/api/themes"], ["PATCH", "/api/account"], ["POST", "/api/mcp"], ["POST", "/api/auth/login"]] as const) {
    const r = await page.request.fetch(path, { method, headers, data: {} });
    expect(r.status(), path).toBe(403);
    expect(((await r.json()) as { statusMessage: string }).statusMessage).toContain("off in the demo");
  }
  const upload = await page.request.post("/api/assets", { headers, multipart: { file: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("x") } } });
  expect(upload.status()).toBe(403);
  for (const path of ["/api/users", "/api/settings", "/api/plugins", "/api/themes/market"]) expect((await page.request.get(path)).ok(), path).toBe(false);
  // Nobody has an account of their own.
  await page.goto("/settings/account");
  await expect(page).toHaveURL(/\/settings\/display$/);
});
