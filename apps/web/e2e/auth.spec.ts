import { test, expect } from "./fixtures";
import { seedAdmin } from "./env";

test.use({ storageState: { cookies: [], origins: [] } });
// Sign-in doesn't depend on the screen size; once per run keeps well under
// the sign-in rate limit.
test.skip(({ isMobile }) => isMobile, "runs on desktop only");

test("signed-out visitors are sent to sign-in and come back after", async ({ page }) => {
  await page.goto("/insights");
  await expect(page).toHaveURL(/\/login/);
  const { email, password } = seedAdmin();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/insights/);
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
});

test("a wrong password shows an error and stays on sign-in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(seedAdmin().email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("signing in works before the page has loaded its scripts, without exposing the password", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const seen: string[] = [];
  page.on("request", (r) => seen.push(r.url()));
  const { email, password } = seedAdmin();
  await page.goto(`${baseURL}/login?next=/findings`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/findings$/);
  expect(seen.some((u) => u.includes(encodeURIComponent(password)) || u.includes(password))).toBe(false);
  await context.close();
});
