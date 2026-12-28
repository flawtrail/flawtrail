import type { APIRequestContext } from "@playwright/test";
import { mailServer, textOf } from "../../worker/test/mail-server";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs } from "./helpers";
import { seedAdmin } from "./env";

// Email settings against a stand-in for a mail server on this machine: nothing
// is sent anywhere. Who gets what, and what the worker sends, is covered by
// apps/worker/test.
test.skip(!/^http:\/\/localhost[:/]/.test(process.env.E2E_BASE_URL ?? "http://localhost:3000"), "the stand-in runs on this machine, where a deployed server can't reach it");

const NOTHING = { enabled: false, host: "", port: 587, security: "starttls", user: "", password: "", from: "", details: false };
let server: Awaited<ReturnType<typeof mailServer>>;
let admin: APIRequestContext;

test.beforeEach(async ({ playwright, baseURL }) => {
  server = await mailServer();
  admin = await apiAs(playwright, baseURL!, "admin");
  const { host } = await settings();
  test.skip(!/^$|^127\.0\.0\.1$|\.invalid$/.test(host), "email is set up here, and its password couldn't be put back afterwards");
  expect((await admin.patch("/api/settings/email", { data: NOTHING })).ok()).toBe(true);
});
test.afterEach(async ({}, info) => {
  if (info.status !== "skipped") await admin.patch("/api/settings/email", { data: NOTHING });
  await admin.dispose();
  await server.close();
});
const settings = async () => (await admin.get("/api/settings/email")).json();

test("an administrator sets up the mail server, tests it and turns email on", async ({ page }) => {
  await page.goto("/settings/email");
  await expect(page.getByText("Fill in the mail server.")).toBeVisible();
  const on = page.getByRole("checkbox", { name: "Email on" });
  await expect(on).toBeDisabled();

  await page.getByLabel("Server", { exact: true }).fill("127.0.0.1");
  await page.getByText("None", { exact: true }).click();
  await expect(page.getByText("Without encryption, anyone on the network path can read and change the emails")).toBeVisible();
  await expect(page.getByLabel("Port")).toHaveValue("25");
  await page.getByLabel("Port").fill(String(server.port));
  await page.getByLabel("From address").fill("pentest@nordlys.example");
  await expect(page.getByRole("button", { name: "Send me a test email" })).toBeDisabled();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Ready. Send yourself a test first.")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Send me a test email" }).click();
  await expect(page.getByText("Test email sent")).toBeVisible();
  expect(server.received).toHaveLength(1);
  expect(server.received[0]).toMatchObject({ from: "pentest@nordlys.example", to: [seedAdmin().email.toLowerCase()] });
  expect(textOf(server.received[0]!.data)).toContain("/settings/notifications");

  await page.locator("label").filter({ has: on }).click();
  await expect(page.getByText("Email is on", { exact: true })).toBeVisible();
  await page.goto("/settings/status");
  await expect(page.getByRole("heading", { name: "Email" })).toBeVisible();
});

test("a failed test says why without repeating the server", async ({ page }) => {
  await server.close();
  server = await mailServer({ answer: (c) => (c.startsWith("RCPT") ? "550 relay-7.internal doesn't know them" : undefined) });
  await admin.patch("/api/settings/email", { data: { host: "127.0.0.1", port: server.port, security: "none", from: "pentest@nordlys.example" } });
  await page.goto("/settings/email");
  await page.getByRole("button", { name: "Send me a test email" }).click();
  await expect(page.getByText("The mail server refused the recipient's address (550).")).toBeVisible();
  await expect(page.getByText("relay-7")).toHaveCount(0);
});

test("a password stays with the server it was given for, and never comes back", async ({ page }) => {
  const save = (data: object) => admin.patch("/api/settings/email", { data });
  const words = "a password nobody sees";
  const good = { host: "mail.nordlys.invalid", port: 587, security: "starttls", user: "robot", password: words, from: "pentest@nordlys.example" };
  for (const change of [{ host: "mail.evil.invalid" }, { port: 2525 }, { security: "none" }]) {
    await save(good);
    expect(await settings()).toMatchObject({ passwordSet: true, problem: null });
    expect((await save({ user: "robot2", from: "other@nordlys.example" })).ok()).toBe(true);
    expect((await settings()).passwordSet).toBe(true);
    expect((await save(change)).ok()).toBe(true);
    expect(await settings()).toMatchObject({ passwordSet: false, ...change });
  }
  // While email is on, that change is refused as a whole.
  await save({ ...good, enabled: true });
  const refused = await save({ host: "mail.evil.invalid" });
  expect(refused.status()).toBe(409);
  const now = await admin.get("/api/settings/email");
  expect(await now.json()).toMatchObject({ enabled: true, host: "mail.nordlys.invalid", passwordSet: true });
  for (const text of [await now.text(), await refused.text(), await (await admin.get("/api/activity")).text()]) {
    expect(text).not.toContain(words);
    expect(text).not.toContain("enc:v1");
  }

  await page.goto("/settings/email");
  await expect(page.getByLabel("Password")).toHaveAttribute("placeholder", "Stored. Type to replace.");
  await page.getByLabel("Server", { exact: true }).fill("mail.other.invalid");
  await expect(page.getByText("Enter the password again.")).toBeVisible();
});

test("only administrators reach the settings, and nothing odd can be saved", async ({ playwright, baseURL }) => {
  for (const who of ["owner", "tester", "consultant"] as const) {
    const api = await apiAs(playwright, baseURL!, who);
    expect((await api.get("/api/settings/email")).status(), who).toBe(403);
    expect((await api.patch("/api/settings/email", { data: { host: "mail.evil.invalid" } })).status(), who).toBe(403);
    expect((await api.post("/api/settings/email-test")).status(), who).toBe(403);
    await api.dispose();
  }
  expect((await admin.patch("/api/settings/email", { data: { enabled: true } })).status()).toBe(409);
  for (const bad of [{ host: "https://mail.example.com" }, { host: "mail.example.com:25" }, { from: "a@b.example\r\nBcc: c@d.example" }, { from: "Reports <a@b.example>" }, { port: 0 }, { security: "maybe" }, { user: "a\r\nQUIT" }]) {
    expect((await admin.patch("/api/settings/email", { data: bad })).status(), JSON.stringify(bad)).toBe(400);
  }
  expect(await settings()).toMatchObject({ enabled: false, host: "", from: "" });
});

test("everybody chooses what they hear about, among what their role can get", async ({ browser, playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  const context = await browser.newContext({ baseURL, storageState: await owner.storageState() });
  const page = await context.newPage();
  try {
    await page.goto("/settings/notifications");
    await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    await expect(page.getByText("Your choices take effect when an administrator turns it on.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "New findings to fix" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Findings to review" })).toHaveCount(0);
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/account/notifications") && r.request().method() === "PATCH");
    await page.getByText("Due dates", { exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole("checkbox", { name: "Due dates" })).not.toBeChecked();
    await expectNoHorizontalOverflow(page);
    expect((await owner.patch("/api/account/notifications", { data: { kind: "everything", on: false } })).status()).toBe(400);
  } finally {
    await owner.patch("/api/account/notifications", { data: { kind: "deadline", on: true } });
    expect((await (await owner.get("/api/account/notifications")).json()).off).toEqual([]);
    await context.close();
    await owner.dispose();
  }
});
