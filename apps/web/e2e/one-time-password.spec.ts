import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test, expect } from "./fixtures";
import { seedAdmin } from "./env";
import { apiAs } from "./helpers";

// A one-time password (pnpm db:setup, pnpm admin:password) lets people in only
// to choose their own.
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(({ isMobile }) => isMobile, "runs on desktop only: signing in is rate limited");

/** Runs the command an operator would, and reads the password it prints. */
function oneTimePasswordFor(email: string): string | null {
  seedAdmin(); // loads .env, for DATABASE_URL
  const db = resolve(import.meta.dirname, "../../../packages/db");
  try {
    const out = execFileSync(process.execPath, ["--import", "tsx", "src/setup/admin-password.ts", email], { cwd: db, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return /[a-z2-9]{5}(?:-[a-z2-9]{5}){3}/.exec(out)?.[0] ?? null;
  } catch {
    return null;
  }
}

test("a one-time password only lets people choose their own", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const { roles } = (await (await admin.get("/api/roles")).json()) as { roles: { id: string; key: string }[] };
  const email = `once-${Date.now()}@nordlys.example`;
  const { id } = await (await admin.post("/api/users", { data: { email, name: "Once Only", roleId: roles.find((r) => r.key === "pentester")!.id, password: "the-first-password" } })).json();
  try {
    const given = oneTimePasswordFor(email);
    test.skip(!given, "needs the database of the server under test in DATABASE_URL");

    await page.goto("/login?next=/findings");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(given!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Choose your password" })).toBeVisible();

    // Nothing else opens, in the browser or on the server.
    await page.goto("/findings");
    await expect(page).toHaveURL(/\/new-password/);
    for (const path of ["/api/findings", "/api/account", "/api/home", "/api/engagements"]) expect((await page.request.get(path)).status(), path).toBe(401);
    const headers = { origin: baseURL! };
    expect((await page.request.post("/api/account/password", { headers, data: { current: given, next: "a-way-around-it" } })).status()).toBe(401);
    expect((await (await page.request.get("/api/auth/me")).json()).user).toBeNull();

    const save = page.getByRole("button", { name: "Save and continue" });
    await page.getByLabel("New password").fill("short");
    await expect(page.getByText("Use at least 10 characters.")).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByLabel("New password").fill(given!);
    await page.getByLabel("Repeat the password").fill(given!);
    await save.click();
    await expect(page.getByRole("alert")).toHaveText(/a different password from the one you were given/);

    await page.getByLabel("New password").fill("my-own-password-now");
    await page.getByLabel("Repeat the password").fill("my-own-password-now");
    await save.click();
    await expect(page).toHaveURL(/\/findings$/);
    await expect(page.getByRole("heading", { level: 1, name: "Findings" })).toBeVisible();

    // The page is gone, and so is the password that was given out.
    await page.goto("/new-password");
    await expect(page).toHaveURL(new RegExp(`^${baseURL}/?$`));
    const other = await playwright.request.newContext({ baseURL, extraHTTPHeaders: headers });
    expect((await other.post("/api/auth/login", { data: { email, password: given } })).status()).toBe(401);
    expect((await other.post("/api/auth/new-password", { data: { next: "without-signing-in" } })).status()).toBe(401);
    await other.dispose();
  } finally {
    await admin.patch(`/api/users/${id}`, { data: { isActive: false } });
    await admin.dispose();
  }
});
