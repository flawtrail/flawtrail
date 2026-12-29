import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { closeDb, db, hashPassword, or, there } from "@flawtrail/db";
import { expectUsable } from "./accessible";
import { seedAdmin } from "./env";
import { expect, test } from "./fixtures";

// Somebody is told before they are signed out, and can stay with one press. The clock of the page
// is moved on, and the session in the database is made as old as it would be then.
test.use({ storageState: { cookies: [], origins: [] } });

const MINUTE = 60_000;
let id: string;
/** How long a session lasts when nothing is done, on the server under test. */
let limit: number;

test.beforeAll(() => void seedAdmin()); // loads .env, so the database address is known
test.beforeEach(async ({ page, baseURL }) => {
  const password = randomBytes(18).toString("base64url");
  const role = there(await db.Role.first({ key: "viewer" }));
  const user = await db.User.create({ email: `session-${randomBytes(6).toString("hex")}@e2e.example`, name: "Session End", roleId: role.id, passwordHash: await hashPassword(password) });
  id = user.id;
  expect((await page.request.post("/api/auth/login", { data: { email: user.email, password }, headers: { origin: baseURL! } })).ok()).toBe(true);
  limit = Math.round(((await left(page)) as { idle: number }).idle / MINUTE) * MINUTE;
  await page.clock.install();
  await page.goto("/settings/display");
});
test.afterEach(async () => {
  await db.ActivityEvent.where((a) => or(a.actorId.eq(id), a.entityId.eq(id))).deleteAndCount();
  await db.User.where({ id }).deleteAndCount();
});
test.afterAll(closeDb);

const left = async (page: Page) => (await page.request.get("/api/auth/session")).json();
const session = async () => there(await db.UserSession.where({ userId: id }).first());
/** As if nothing had happened for so long that this is left. */
const lastSeen = (leaves: number) => db.UserSession.where({ userId: id }).updateAndCount({ lastSeenAt: new Date(Date.now() - limit + leaves) });
const lasts = (ms: number) => db.UserSession.where({ userId: id }).updateAndCount({ expiresAt: new Date(Date.now() + ms) });
/** Moves the page on until it asks how much is left, and waits for the answer: before it has one, it doesn't know when to ask again. */
const later = (page: Page) =>
  expect(async () => {
    const [answer] = await Promise.all([page.waitForResponse("**/api/auth/session", { timeout: 2_000 }), page.clock.fastForward(limit)]);
    await answer.finished();
  }).toPass({ timeout: 15_000 });

test("two minutes before, one press keeps them signed in", async ({ page }) => {
  const dialog = page.getByRole("dialog", { name: "Are you still there?" });
  await later(page);
  await expect(dialog, "they did something not long ago").toHaveCount(0);

  await lastSeen(1.9 * MINUTE);
  await later(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription("Nothing has happened for a while. You will be signed out in 2 minutes.");
  await expect(dialog.getByRole("timer")).toHaveText(/^1:\d\d$/);
  await expectUsable(page, "a session that ends");
  const before = (await session()).lastSeenAt.getTime();
  await left(page);
  expect((await session()).lastSeenAt.getTime(), "asking isn't doing something").toBe(before);

  // The seconds go on, and what is read out stays.
  const said = await dialog.getByRole("timer").innerText();
  await page.clock.runFor(3_000);
  await expect(dialog.getByRole("timer")).not.toHaveText(said);
  await expect(dialog).toHaveAccessibleDescription(/in 2 minutes\.$/);

  // Nobody who was writing signs out with the next space.
  await expect(dialog.getByRole("button", { name: "Stay signed in" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dialog).toHaveCount(0);
  expect(Date.now() - (await session()).lastSeenAt.getTime()).toBeLessThan(20_000);
});

test("what they do in another tab takes the question away", async ({ page, context }) => {
  const dialog = page.getByRole("dialog", { name: "Are you still there?" });
  await lastSeen(1.9 * MINUTE);
  await later(page);
  await expect(dialog).toBeVisible();
  const other = await context.newPage();
  await other.goto("/findings");
  await expect.poll(async () => (await session()).lastSeenAt.getTime()).toBeGreaterThan(Date.now() - MINUTE);
  await page.clock.runFor(11_000);
  await expect(dialog).toHaveCount(0);
});

test("the end that nobody can put off is said once, and then they sign in again", async ({ page }) => {
  const dialog = page.getByRole("dialog", { name: "You have to sign in again soon" });
  await lasts(4.9 * MINUTE);
  await later(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("You will be signed out in 5 minutes");
  await expect(dialog).toContainText("Findings and reports are saved while you write.");
  await expect(dialog.getByRole("button")).toHaveText(["OK"]);
  await page.keyboard.press("Space");
  await expect(dialog, "somebody who was writing hasn't read it yet").toBeVisible();
  await expectUsable(page, "a session that can't last longer");
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(30_000);
  await expect(dialog, "once is enough").toHaveCount(0);

  await lasts(-1_000);
  await page.clock.runFor(11_000);
  const over = page.getByRole("dialog", { name: "You have been signed out" });
  await expect(over).toBeVisible();
  await over.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\?next=(\/|%2F)settings(\/|%2F)display$/);
});
