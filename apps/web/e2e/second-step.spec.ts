import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { encryptSecret, hashPassword, db, count, or, there } from "@flawtrail/db";
import { newTotpSecret, totpCode, totpStep } from "../server/utils/totp";
import { expectUsable } from "./accessible";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// The second step of signing in with a password. Codes are computed here from
// the key the page shows, as an authenticator app would. Works on people of
// its own and removes them afterwards.
test.use({ storageState: { cookies: [], origins: [] } });

interface Person {
  id: string;
  email: string;
  password: string;
}
const people: string[] = [];
const contexts: APIRequestContext[] = [];
let baseURL: string;
let browser: () => Promise<APIRequestContext>;

test.beforeAll(() => {
  seedAdmin(); // loads .env, so the database address is known
});
test.beforeEach(({ playwright, baseURL: url }) => {
  baseURL = url!;
  browser = async () => {
    const c = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
    contexts.push(c);
    return c;
  };
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  const ids = people.splice(0);
  await db.ActivityEvent.where((a) => or(a.actorId.in(ids), a.entityId.in(ids))).deleteAndCount();
  await db.User.where((u) => u.id.in(ids)).deleteAndCount();
});

async function newPerson(data: { role?: string; passwordOnce?: boolean } = {}): Promise<Person> {
  const password = randomBytes(18).toString("base64url");
  const role = there(await db.Role.first({ key: data.role ?? "viewer" }));
  const user = await db.User.create({ email: `second-${randomBytes(6).toString("hex")}@e2e.example`, name: "Second Step", roleId: role.id, passwordHash: await hashPassword(password), passwordOnce: !!data.passwordOnce });
  people.push(user.id);
  return { id: user.id, email: user.email, password };
}
/** A code works once, so another sign-in would have to wait for the next one. This forgets which was used. */
async function freshCode(p: Person, secret: string): Promise<string> {
  there(await db.User.where({ id: p.id }).updateFirst({ totpStep: null }));
  return totpCode(secret, totpStep());
}
const wrongCode = (secret: string) => String((Number(totpCode(secret, totpStep())) + 500_000) % 1_000_000).padStart(6, "0");
const actionsOf = async (p: Person) => (await db.ActivityEvent.where((a) => or(a.actorId.eq(p.id), a.entityId.eq(p.id))).orderBy([(a) => a.createdAt.asc(), (a) => a.id.asc()]).select("action").all()).map((e) => e.action);

// ── In the browser ──

async function typePassword(page: Page, p: Person, next = "/settings/account") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(p.email);
  await page.getByLabel("Password").fill(p.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
const shownSecret = async (page: Page) => (await page.locator("[data-secret]").innerText()).replace(/\s/g, "");
const at = (path: string) => `${baseURL}${path}`;
const heading = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
/** Every recovery code can be read to its end: nobody sees them a second time. */
const expectWhole = async (page: Page) => expect(await page.getByRole("list", { name: "Recovery codes" }).evaluate((ul) => ul.scrollWidth <= ul.clientWidth)).toBe(true);
const section = (page: Page) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Two-factor authentication" }) });

test("turn it on, then sign in with a code and with a recovery code", async ({ page }) => {
  const p = await newPerson();
  const elsewhere = await browser();
  expect((await elsewhere.post("/api/auth/login", { data: { email: p.email, password: p.password } })).status()).toBe(200);

  await typePassword(page, p);
  await section(page).getByRole("button", { name: "Turn on" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Current password").fill("not-the-password");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByRole("alert")).toContainText("current password isn't right");
  await dialog.getByLabel("Current password").fill(p.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByRole("img", { name: /QR code/ })).toBeVisible();
  const secret = await shownSecret(page);
  await expectNoHorizontalOverflow(page);

  // It counts only once a code was right.
  await dialog.getByLabel(/six-digit code/).fill(wrongCode(secret));
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(dialog.getByRole("alert")).toContainText("That code isn't right");
  expect(there(await db.User.first({ id: p.id }))).toMatchObject({ totpSince: null });
  await dialog.getByLabel(/six-digit code/).fill(totpCode(secret, totpStep()));
  await dialog.getByRole("button", { name: "Turn on" }).click();

  const list = dialog.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(list).toHaveCount(10);
  const codes = await list.allInnerTexts();
  expect(new Set(codes).size).toBe(10);
  await expectWhole(page);
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("recovery-codes.txt");
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "I've saved them" }).click();
  await expect(section(page).getByText(/10 recovery codes left/)).toBeVisible();
  await expect(page.getByText(/^Password and code, active/)).toBeVisible();
  expect((await elsewhere.get("/api/account")).status(), "the other session has ended").toBe(401);

  // Nothing in the database gives them away.
  const row = there(await db.User.where({ id: p.id }).include("recoveryCodes").first());
  expect(row.totpSecret).toMatch(/^enc:v1:/);
  expect(JSON.stringify(row)).not.toContain(secret);
  for (const c of codes) expect(JSON.stringify(row)).not.toContain(c.replaceAll("-", ""));

  await page.context().clearCookies();
  await typePassword(page, p);
  await heading(page, "Enter your code");
  await expectUsable(page, "/second-step");
  await expect(page).toHaveURL(at("/second-step?next=/settings/account"));
  await expectNoHorizontalOverflow(page);
  await page.goto("/findings");
  await expect(page).toHaveURL(at("/second-step?next=/findings"));
  await page.getByLabel("Code").fill(wrongCode(secret));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("That code isn't right");
  await page.getByLabel("Code").fill(await freshCode(p, secret));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(at("/findings"));
  await page.goto("/second-step");
  await expect(page).toHaveURL(new RegExp(`^${baseURL}/?$`));

  // The phone is gone.
  await page.context().clearCookies();
  await typePassword(page, p);
  await page.getByRole("link", { name: "Use a recovery code instead" }).click();
  await heading(page, "Use a recovery code");
  await expectUsable(page, "/second-step with a recovery code");
  await page.getByLabel("Recovery code").fill(codes[3]!.toUpperCase());
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(at("/settings/account"));
  await expect(page.getByText("9 recovery codes left", { exact: true })).toBeVisible();

  expect(await actionsOf(p)).toEqual(["signed_in", "signed_in", "turned_on_second_step", "second_step_failed", "signed_in", "used_recovery_code", "signed_in"]);
});

test("new recovery codes, and turning it off", async ({ page }) => {
  const p = await newPerson();
  const { api, codes } = await withSecondStep(p);
  const used = await db.RecoveryCode.where({ userId: p.id }).limit(8).select("id").all();
  await db.RecoveryCode.where((r) => r.id.in(used.map((c) => c.id))).updateAndCount({ usedAt: new Date() });
  await page.context().addCookies((await api.storageState()).cookies);
  await page.goto("/settings/account");
  await expect(section(page).getByText(/Only 2 recovery codes left/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await section(page).getByRole("button", { name: "New recovery codes" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Current password").fill(p.password);
  await dialog.getByRole("button", { name: "Generate new codes" }).click();
  const list = dialog.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(list).toHaveCount(10);
  const renewed = await list.allInnerTexts();
  await dialog.getByRole("button", { name: "I've saved them" }).click();
  await expect(section(page).getByText(/Only 2/)).toHaveCount(0);
  const other = await halfway(p);
  expect(await giveCode(other, codes[9]!), "an old one").toBe(400);
  expect(await giveCode(other, renewed[0]!)).toBe(200);

  await section(page).getByRole("button", { name: "Turn off" }).click();
  await dialog.getByLabel("Current password").fill(p.password);
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(section(page).getByText("You sign in with your password only.")).toBeVisible();
  expect(await count(db.RecoveryCode.where({ userId: p.id }))).toBe(0);
  await page.context().clearCookies();
  await typePassword(page, p);
  await expect(page).toHaveURL(at("/settings/account"));
});

test("the code page works before it has loaded its scripts", async ({ browser: chrome }) => {
  const p = await newPerson();
  const { secret, codes } = await withSecondStep(p);
  const context = await chrome.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const seen: string[] = [];
  page.on("request", (r) => seen.push(r.url()));
  const enterPassword = async () => {
    await page.goto(`${baseURL}/login?next=/findings`);
    await page.getByLabel("Email").fill(p.email);
    await page.getByLabel("Password").fill(p.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(at("/second-step?next=/findings"));
  };
  await enterPassword();
  await page.getByLabel("Code").fill(wrongCode(secret));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("That code isn't right");
  const code = await freshCode(p, secret);
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(at("/findings"));

  await context.clearCookies();
  await enterPassword();
  await page.getByRole("link", { name: "Use a recovery code instead" }).click();
  await page.getByLabel("Recovery code").fill("abcd-abcd-abcd-abcd");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("That recovery code isn't right");
  await page.getByLabel("Recovery code").fill(codes[0]!);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(at("/findings"));
  expect(seen.filter((u) => u.includes(code) || u.includes(codes[0]!))).toEqual([]);

  // Too late: the password was right a while ago.
  await context.clearCookies();
  await enterPassword();
  await db.UserSession.where({ userId: p.id, waitsFor: "code" }).updateAndCount({ expiresAt: new Date() });
  await page.getByLabel("Code").fill(await freshCode(p, secret));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/login\?/);
  await expect(page.getByRole("alert")).toContainText("Sign in again");
  await context.close();
});

test.describe("asked of everyone", () => {
  test.afterEach(async () => {
    there(await db.OrgSettings.where({ id: "org" }).updateFirst({ twoFactorRequired: false }));
  });

  test("an administrator with one of their own turns it on, and nobody is thrown out", async ({ page }) => {
    const admin = await newPerson({ role: "admin" });
    const p = await newPerson();
    const before = await signedIn(p);
    const own = await signedIn(admin);
    expect((await own.patch("/api/settings", { data: { twoFactorRequired: true } })).status(), "with a password alone").toBe(409);
    await page.context().addCookies((await own.storageState()).cookies);
    await page.goto("/settings/sign-in");
    const toggle = page.getByRole("checkbox", { name: "Require two-factor authentication" });
    await expect(toggle).toBeDisabled();
    await section(page).getByRole("link", { name: "Your account" }).click();
    await heading(page, "Your account");

    await turnOn(own, admin);
    await page.goto("/settings/sign-in");
    await toggle.press("Space");
    await expect(section(page).getByText("Required for everyone who signs in with a password")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect((await before.get("/api/account")).status(), "already signed in").toBe(200);
    expect((await own.get("/api/account")).status()).toBe(200);

    // The next time, they set it up first.
    await page.context().clearCookies();
    await typePassword(page, p, "/findings");
    await heading(page, "Set up two-factor authentication");
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const first = await shownSecret(page);
    for (const path of ["/api/findings", "/api/account", "/api/home"]) expect((await page.request.get(path)).status(), path).toBe(401);
    await page.goto("/settings/account");
    await expect(page).toHaveURL(at("/second-step/setup?next=/settings/account"));
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    const secret = await shownSecret(page);
    expect(secret, "never the one somebody may have seen before").not.toBe(first);
    await page.getByLabel(/six-digit code/).fill(totpCode(secret, totpStep()));
    await page.getByRole("button", { name: "Turn on and continue" }).click();
    await heading(page, "Save your recovery codes");
    await expectUsable(page, "the recovery codes");
    await expect(page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem")).toHaveCount(10);
    await expectWhole(page);
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "I've saved them" }).click();
    await expect(page).toHaveURL(at("/settings/account"));
    await expect(section(page).getByText(/10 recovery codes left/)).toBeVisible();
    expect((await before.get("/api/account")).status(), "turning it on ends the others").toBe(401);
    expect(await actionsOf(p)).toEqual(["signed_in", "turned_on_second_step", "signed_in"]);
  });

  test("with a one-time password they choose their own first", async ({ page }) => {
    there(await db.OrgSettings.where({ id: "org" }).updateFirst({ twoFactorRequired: true }));
    const p = await newPerson({ passwordOnce: true });
    await typePassword(page, p, "/findings");
    await heading(page, "Choose your password");
    await expectUsable(page, "/new-password");
    expect((await page.request.post("/api/auth/second-step/start", { headers: { origin: baseURL } })).status(), "not yet").toBe(401);
    await page.getByLabel("New password").fill("my-own-password-now");
    await page.getByLabel("Repeat the password").fill("my-own-password-now");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await heading(page, "Set up two-factor authentication");
    await expect(page).toHaveURL(at("/second-step/setup?next=/findings"));
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    await expectUsable(page, "/second-step/setup");
    expect((await page.request.get("/api/account")).status()).toBe(401);
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    await page.getByLabel(/six-digit code/).fill(totpCode(await shownSecret(page), totpStep()));
    await page.getByRole("button", { name: "Turn on and continue" }).click();
    await page.getByRole("button", { name: "I've saved them" }).click();
    await expect(page).toHaveURL(at("/findings"));
  });
});

test("an administrator sees who has one, and removes it when the phone is gone", async ({ page, playwright }) => {
  const admin = await apiAs(playwright, baseURL, "admin");
  contexts.push(admin);
  const p = await newPerson();
  const { api: theirs } = await withSecondStep(p);
  const waiting = await halfway(p);
  await page.context().addCookies((await admin.storageState()).cookies);
  await page.goto("/settings/people");
  await page.getByLabel("Search people").fill(p.email);
  await page.getByRole("row", { name: new RegExp(p.email) }).click();
  const sheet = page.getByRole("dialog", { name: "Second Step" });
  await expect(sheet.getByText("Password and code")).toBeVisible();
  await expect(sheet.getByText(/^On since /)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Sign out everywhere" })).toBeVisible();
  await sheet.getByRole("button", { name: "Remove two-factor authentication" }).click();
  await page.getByRole("dialog", { name: "Remove two-factor authentication" }).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(sheet.getByText("Not set up")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Remove two-factor authentication" })).toHaveCount(0);
  for (const api of [theirs, waiting]) expect(await me(api)).toEqual({ user: null });
  await signedIn(p);
  expect(there(await db.ActivityEvent.where({ action: "removed_second_step", entityId: p.id }).include("actor").first())).toMatchObject({ actor: { email: seedAdmin().email }, metadata: { name: "Second Step", sessionsEnded: 2 } });
});

// ── Ways around it ──

const login = (api: APIRequestContext, p: Person) => api.post("/api/auth/login", { data: { email: p.email, password: p.password } });
const me = async (api: APIRequestContext) => (await (await api.get("/api/auth/me")).json()) as { user: unknown; secondStep?: string };
const giveCode = (api: APIRequestContext, code: string) => api.post("/api/auth/second-step", { data: { code } }).then((r) => r.status());
async function signedIn(p: Person) {
  const api = await browser();
  expect((await login(api, p)).status()).toBe(200);
  expect((await me(api)).user).toBeTruthy();
  return api;
}
async function turnOn(api: APIRequestContext, p: Person) {
  const { secret } = (await (await api.post("/api/account/second-step/start", { data: { password: p.password } })).json()) as { secret: string };
  const res = await api.post("/api/account/second-step/turn-on", { data: { code: totpCode(secret, totpStep()) } });
  expect(res.status()).toBe(200);
  return { secret, codes: ((await res.json()) as { recoveryCodes: string[] }).recoveryCodes };
}
async function withSecondStep(p: Person) {
  const api = await signedIn(p);
  return { api, ...(await turnOn(api, p)) };
}
/** A browser that gave the right password and nothing else. */
async function halfway(p: Person) {
  const api = await browser();
  expect((await login(api, p)).status()).toBe(200);
  expect(await me(api)).toEqual({ user: null, secondStep: "code" });
  return api;
}
async function anyRoom() {
  const { id } = there(await db.Engagement.select("id").first());
  return { data: { room: `report:${id}` } };
}
const cookieOf = async (api: APIRequestContext) => (await api.storageState()).cookies.find((c) => c.name === "flawtrail-session")!.value;

test.describe("ways around it", () => {
  test.skip(({ isMobile }) => isMobile, "the same on every screen");

  test("the password alone opens nothing on the whole server", async () => {
    // Two requests to each of some 300 addresses, which a slow machine needs more than a minute for.
    test.setTimeout(180_000);
    const p = await newPerson({ role: "admin" });
    await withSecondStep(p);
    const half = await halfway(p);
    const guest = await browser();
    const root = resolve(import.meta.dirname, "../server/api");
    const routes = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => relative(root, join(f.parentPath, f.name)).split(sep).join("/"))
      // Those that start or end a sign-in, and the one that says it is half done.
      .filter((f) => !/^auth\/(login|logout|me|oauth|second-step|passkey)/.test(f));
    expect(routes.length).toBeGreaterThan(200);
    const ask = (api: APIRequestContext, file: string) => {
      const [, path, method] = /^(.*?)(?:\.(get|post|put|patch|delete))?\.ts$/.exec(file)!;
      const url = `/api/${path!.replace(/\/index$/, "").replace(/\[[^\]]+\]/g, "x")}`;
      return api.fetch(url, { method: method ?? "get", ...(method && method !== "get" && { data: {} }) }).then((r) => r.status());
    };
    const open: string[] = [];
    for (const file of routes) {
      const [a, b] = await Promise.all([ask(half, file), ask(guest, file)]);
      expect(a, `${file}: the same as for a stranger`).toBe(b);
      if (a < 400) open.push(file);
    }
    expect(open.sort(), "what anyone may read").toEqual(["auth/providers.get.ts", "brand/index.get.ts", "health.get.ts"]);
    // Some routes read the request before they look at who sends it.
    expect((await half.post("/api/collab", await anyRoom())).status()).toBe(401);
    expect((await half.post("/api/account/password", { data: { current: p.password, next: "a-way-around-it" } })).status()).toBe(401);
    // What the framework itself says about the session.
    expect(await (await half.get("/api/_auth/session")).text()).not.toContain(p.email);
    expect(there(await db.User.first({ id: p.id }))).toMatchObject({ isActive: true, totpSince: expect.any(Date) });
  });

  test("a code and a recovery code work once, also at the same moment", async () => {
    const p = await newPerson();
    const { secret, codes } = await withSecondStep(p);
    // The code that turned it on is used up.
    const step = (there(await db.User.first({ id: p.id }))).totpStep!;
    const first = await halfway(p);
    expect(await giveCode(first, totpCode(secret, step))).toBe(400);
    const code = await freshCode(p, secret);
    for (const [api, value] of [[first, code], [await halfway(p), codes[0]!]] as const) {
      const results = await Promise.all(Array.from({ length: 6 }, () => giveCode(api, value)));
      expect(results.filter((r) => r === 200), String(results)).toHaveLength(1);
    }
    const again = await halfway(p);
    for (const value of [code, codes[0]!]) expect(await giveCode(again, value)).toBe(400);
    expect(await count(db.RecoveryCode.where({ userId: p.id, usedAt: null }))).toBe(9);
  });

  test("the finished session has a new secret, and a half one doesn't last", async () => {
    const p = await newPerson();
    const { secret, codes } = await withSecondStep(p);
    const api = await halfway(p);
    const half = await cookieOf(api);
    const row = there(await db.UserSession.first({ userId: p.id, waitsFor: "code" }));
    expect(row.expiresAt.getTime() - row.authenticatedAt.getTime()).toBe(10 * 60_000);
    expect((there(await db.User.first({ id: p.id }))).lastLoginAt!.getTime(), "not a sign-in yet").toBeLessThan(row.authenticatedAt.getTime());
    expect(await giveCode(api, await freshCode(p, secret))).toBe(200);
    expect(await cookieOf(api)).not.toBe(half);
    const thief = await browser();
    expect((await thief.get("/api/account", { headers: { cookie: `flawtrail-session=${half}` } })).status()).toBe(401);
    expect(await count(db.UserSession.where({ id: row.id }))).toBe(0);

    // Expired, or ended by someone.
    for (const end of [() => db.UserSession.where({ userId: p.id, waitsFor: "code" }).updateAndCount({ expiresAt: new Date() }), () => db.UserSession.where({ userId: p.id }).deleteAndCount()]) {
      const late = await halfway(p);
      await end();
      expect(await giveCode(late, codes[1]!)).toBe(401);
    }
    expect(await count(db.RecoveryCode.where({ userId: p.id, usedAt: null })), "none were used up").toBe(10);
    expect(await giveCode(await browser(), codes[1]!), "without the password").toBe(401);
  });

  test("a session from before, or one that slipped in, needs a code too", async () => {
    const p = await newPerson();
    const old = await signedIn(p);
    const secret = newTotpSecret();
    there(await db.User.where({ id: p.id }).updateFirst({ totpSince: new Date(), totpSecret: encryptSecret(secret) }));
    expect(await me(old)).toEqual({ user: null, secondStep: "code" });
    expect((await old.get("/api/account")).status()).toBe(401);
    expect(await giveCode(old, totpCode(secret, totpStep()))).toBe(200);
    expect((await old.get("/api/account")).status()).toBe(200);
  });

  test("an open session alone neither turns it on nor off, nor makes new codes", async () => {
    const p = await newPerson();
    const plain = await signedIn(p);
    for (const password of ["", "not-the-password"]) expect((await plain.post("/api/account/second-step/start", { data: { password } })).status()).toBe(400);
    expect((await plain.post("/api/account/second-step/turn-on", { data: { code: "123456" } })).status(), "nothing was started").toBe(409);
    expect((await plain.post("/api/account/second-step/recovery-codes", { data: { password: p.password } })).status(), "it is off").toBe(409);
    expect((await plain.post("/api/account/second-step/turn-off", { data: { password: p.password } })).status(), "it is off").toBe(409);
    await turnOn(plain, p);
    expect((await plain.post("/api/account/second-step/start", { data: { password: p.password } })).status(), "would replace the secret").toBe(409);
    for (const what of ["turn-off", "recovery-codes"]) expect((await plain.post(`/api/account/second-step/${what}`, { data: {} })).status(), what).toBe(400);
    expect(await count(db.RecoveryCode.where({ userId: p.id }))).toBe(10);

    // Nor through the administrators' way, on themselves or by someone who isn't one.
    const admin = await newPerson({ role: "admin" });
    const { api } = await withSecondStep(admin);
    expect((await api.delete(`/api/users/${admin.id}/second-step`)).status()).toBe(409);
    expect((await api.patch(`/api/users/${admin.id}`, { data: { password: "a-way-around-it" } })).status()).toBe(409);
    expect((await plain.delete(`/api/users/${admin.id}/second-step`)).status()).toBe(403);
    expect((await api.delete(`/api/users/${(await newPerson()).id}/second-step`)).status(), "has none").toBe(409);
  });

  test("people without a password aren't offered one", async () => {
    const p = await newPerson();
    const api = await signedIn(p);
    there(await db.User.where({ id: p.id }).updateFirst({ passwordHash: null }));
    expect(((await (await api.get("/api/account")).json()) as { secondStep: unknown }).secondStep).toMatchObject({ offered: false, since: null });
    expect((await api.post("/api/account/second-step/start", { data: {} })).status()).toBe(409);
  });

  test("ending sessions also closes live editing", async ({ playwright }) => {
    const p = await newPerson({ role: "admin" });
    const { api } = await withSecondStep(p);
    const room = await anyRoom();
    const { ticket } = (await (await api.post("/api/collab", room)).json()) as { ticket: string };
    const ws = new WebSocket(`${baseURL.replace(/^http/, "ws")}/collab?ticket=${ticket}`);
    const closed = new Promise((done) => ws.addEventListener("close", done, { once: true }));
    await new Promise((done) => ws.addEventListener("message", done, { once: true }));
    const admin = await apiAs(playwright, baseURL, "admin");
    contexts.push(admin);
    expect((await admin.delete(`/api/users/${p.id}/second-step`)).status()).toBe(200);
    await closed;
  });

  test("the way back in from the server", async () => {
    const p = await newPerson();
    const { codes } = await withSecondStep(p);
    const command = (...args: string[]) =>
      execFileSync(process.execPath, ["--import", "tsx", "src/setup/admin-password.ts", p.email, ...args], { cwd: resolve(import.meta.dirname, "../../../packages/db"), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const password = (out: string) => /[a-z2-9]{5}(?:-[a-z2-9]{5}){3}/.exec(out)![0];

    // Only the password was lost: the code comes first, then a password of their own.
    const out = command();
    expect(out).toContain("--remove-second-step");
    const api = await browser();
    await login(api, { ...p, password: password(out) });
    expect(await me(api)).toEqual({ user: null, secondStep: "code" });
    expect((await api.post("/api/auth/new-password", { data: { next: "a-way-around-it" } })).status()).toBe(401);
    expect(await giveCode(api, codes[0]!)).toBe(200);
    expect(await me(api)).toMatchObject({ user: null, newPassword: { email: p.email } });
    expect((await api.post("/api/auth/new-password", { data: { next: "my-own-password-now" } })).status()).toBe(200);
    expect((await api.get("/api/account")).status()).toBe(200);

    // Both were.
    const both = command("--remove-second-step");
    expect((await api.get("/api/account")).status()).toBe(401);
    await login(api, { ...p, password: password(both) });
    expect(await me(api)).toMatchObject({ user: null, newPassword: { email: p.email } });
    expect(there(await db.User.where({ id: p.id }).include("recoveryCodes").first())).toMatchObject({ totpSecret: "", totpSince: null, recoveryCodes: [] });
    expect(await actionsOf(p)).toEqual(["signed_in", "turned_on_second_step", "made_password", "used_recovery_code", "signed_in", "changed_password", "removed_second_step", "made_password", "signed_in"]);
  });
});
