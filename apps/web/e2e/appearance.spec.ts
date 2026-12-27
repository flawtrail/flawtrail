import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { storageFor } from "./env";
import { apiAs, engagementIds } from "./helpers";

// Settings → Appearance: how the organisation makes Flawtrail look, for everyone and
// on the sign-in page, in the light and the dark appearance. Settings → Display:
// how one person wants to see it.

const LOGO = (fill: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 48" width="200" height="48"><rect width="44" height="44" x="2" y="2" rx="10" fill="${fill}"/><path d="M60 14h120v8H60zm0 14h80v8H60z" fill="${fill}"/></svg>`);

test.afterEach(async ({ playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const usual = { appTitle: "", accentColor: "", tone: "cool", menuStyle: "light", corners: "standard", typeface: "", colorMode: "system", signInText: "", logoId: null, logoDarkId: null, tabIconId: null, signInImageId: null };
  for (const [url, data] of [["/api/settings", usual], ["/api/account", { textSize: "standard", density: "comfortable", contrast: "standard" }]] as const) {
    const r = await api.patch(url, { data });
    expect(r.ok(), await r.text()).toBe(true);
  }
  await api.dispose();
});

const token = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), `--sk-${name}`);
const accent = (page: Page) => token(page, "accent");
/** A field with a picture in it, by its label. */
const picture = (page: Page, label: string) => page.locator("div", { has: page.getByText(label, { exact: true }) }).filter({ has: page.locator('input[type="file"]') }).last();
async function save(page: Page) {
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Appearance saved")).toBeVisible();
}

test("an administrator gives Flawtrail the organisation's colour and logo", async ({ page, browser, baseURL }, info) => {
  await page.goto("/settings/appearance");
  expect(await accent(page)).toBe("#6046d8");
  await page.getByRole("button", { name: "Teal" }).click();
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  // Only the example shows it until it is saved.
  expect(await accent(page)).toBe("#6046d8");
  await picture(page, "Logo").locator("input").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: LOGO("#0f6e75") });
  await expect(page.getByRole("img", { name: "Your logo" })).toHaveCount(2);
  await picture(page, "Logo for dark backgrounds").locator("input").setInputFiles({ name: "logo-dark.svg", mimeType: "image/svg+xml", buffer: LOGO("#ffffff") });
  await expect(page.getByRole("button", { name: "Replace" })).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
  await save(page);
  await expect.poll(() => accent(page)).toBe("#0f6e75");

  // On the first paint of the next page, in both appearances.
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    if (info.project.name === "mobile") await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("link", { name: "Nordlys" }).getByRole("img").filter({ visible: true })).toHaveCount(1);
    await page.screenshot({ path: info.outputPath(`home-${colorScheme}.png`) });
  }

  // Before signing in, too.
  const outside = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const login = await outside.newPage();
  await login.goto("/login");
  await expect(login.getByRole("img", { name: /Nordlys/ }).filter({ visible: true })).toHaveCount(1);
  expect(await accent(login)).toBe("#0f6e75");
  await login.screenshot({ path: info.outputPath("login.png") });

  // The public address gives the logo and nothing else that was uploaded.
  const brand = (await (await outside.request.get("/api/brand")).json()) as { logo: string };
  const logo = await outside.request.get(`/api/brand/logo?v=${brand.logo}`);
  expect(logo.headers()["content-type"]).toBe("image/svg+xml");
  expect(logo.headers()["content-security-policy"]).toContain("sandbox");
  expect((await outside.request.get("/api/brand/logo?v=something-else")).status()).toBe(404);
  expect((await outside.request.get("/api/brand/logo")).status()).toBe(404);
  expect((await outside.request.get(`/api/assets/${brand.logo}`)).status()).toBe(401);
  await outside.close();
});

test("a colour too light to read is used a shade darker", async ({ page, request, playwright, baseURL }) => {
  await page.goto("/settings/appearance");
  await page.getByLabel("Your own, colour code").fill("#ffe14d");
  await page.getByLabel("Your own, colour code").press("Enter");
  await expect(page.getByText("too light to read as text")).toBeVisible();
  await save(page);
  expect(((await (await request.get("/api/brand")).json()) as { accent: string }).accent).toBe("#ffe14d");
  expect(await accent(page)).not.toBe("#ffe14d");

  const headers = { origin: baseURL! };
  for (const accentColor of ["red", "#fff", "#0f6e75;}body{display:none}"]) expect((await request.patch("/api/settings", { data: { accentColor }, headers })).status()).toBe(400);
  // Only a logo may become public.
  const form = { file: { name: "a.svg", mimeType: "image/svg+xml", buffer: LOGO("#123456") }, kind: "image" };
  const image = (await (await request.post("/api/assets", { multipart: form, headers })).json()) as { id: string };
  expect((await request.patch("/api/settings", { data: { logoId: image.id }, headers })).status()).toBe(400);
  expect((await request.patch("/api/settings", { data: { signInImageId: image.id }, headers })).status()).toBe(400);
  for (const data of [{ tone: "pink" }, { menuStyle: "" }, { corners: "9px" }, { typeface: "Comic Sans" }, { colorMode: "sepia" }, { appTitle: "x".repeat(41) }, { appTitle: "two\nlines" }, { signInText: "x".repeat(201) }])
    expect((await request.patch("/api/settings", { data, headers })).status(), JSON.stringify(data)).toBe(400);
  for (const data of [{ textSize: "huge" }, { density: "none" }, { contrast: "" }]) expect((await request.patch("/api/account", { data, headers })).status(), JSON.stringify(data)).toBe(400);
  const tester = await apiAs(playwright, baseURL!, "tester");
  expect((await tester.patch("/api/settings", { data: { accentColor: "#0f6e75" } })).status()).toBe(403);
  await tester.dispose();
});

test("an administrator changes the name, the menu, the greys, the corners and the sign-in page", async ({ page, browser, baseURL }, info) => {
  await page.goto("/settings/appearance");
  await expect(page.getByRole("button", { name: "Back to the usual look" })).toBeDisabled();
  await page.getByRole("group", { name: "Your colour" }).getByRole("button", { name: "Teal" }).click();
  await page.getByRole("group", { name: "Backgrounds and greys" }).getByRole("button", { name: "Warm" }).click();
  await page.getByRole("group", { name: "Menu" }).getByRole("button", { name: "In your colour" }).click();
  await page.getByRole("group", { name: "Corners" }).getByRole("button", { name: "Sharp" }).click();
  await page.getByRole("combobox", { name: "Typeface" }).click();
  await page.getByRole("option", { name: "IBM Plex Sans" }).click();
  await page.getByLabel("What it is called here").fill("Nordlys Findings");
  await picture(page, "Tab icon").locator("input").setInputFiles({ name: "icon.svg", mimeType: "image/svg+xml", buffer: LOGO("#0f6e75") });
  await picture(page, "Picture").locator("input").setInputFiles({ name: "wall.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" width="1600" height="900"><defs><linearGradient id="a" y2="1"><stop stop-color="#9fc7c9"/><stop offset="1" stop-color="#0c3b40"/></linearGradient></defs><path fill="url(#a)" d="M0 0h16v9H0z"/></svg>') });
  await page.getByLabel("A line of text").fill("Trouble signing in? Call the <b>service desk</b>.");
  await page.getByText("Sign-in page", { exact: true }).last().click();
  await expect(page.getByRole("img", { name: "Your sign-in picture" })).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: info.outputPath("settings.png"), fullPage: true });
  await save(page);

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/findings");
    await expect(page).toHaveTitle(/ · Nordlys Findings$/);
    expect(await page.locator('link[rel="icon"]').getAttribute("href")).toContain("/api/brand/logo?v=");
    expect(await token(page, "radius-lg")).toBe("2px");
    expect(await token(page, "font-sans")).toContain("IBM Plex Sans");
    if (info.project.name === "mobile") await page.getByRole("button", { name: "Open navigation" }).click();
    const menu = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await expect(menu.getByText("Nordlys Findings")).toBeVisible();
    // The same deep shade with light text in both appearances.
    expect(await menu.evaluate((n) => getComputedStyle(n).backgroundColor)).toMatch(/^rgb\((\d|[1-8]\d), (\d|[1-9]\d|1[01]\d), /);
    await page.screenshot({ path: info.outputPath(`findings-${colorScheme}.png`) });
  }

  const outside = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const login = await outside.newPage();
  await login.goto("/login");
  await expect(login).toHaveTitle("Sign in · Nordlys Findings");
  // Plain text, whatever was typed.
  await expect(login.getByText("Call the <b>service desk</b>.")).toBeVisible();
  await expectNoHorizontalOverflow(login);
  await login.screenshot({ path: info.outputPath("login.png") });
  await outside.close();

  // Only the form changes until it is saved.
  await page.goto("/settings/appearance");
  await page.getByRole("button", { name: "Back to the usual look" }).click();
  await expect(page.getByRole("group", { name: "Corners" }).getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "true");
  expect(await token(page, "radius-lg")).toBe("2px");
  await save(page);
  await expect.poll(() => token(page, "radius-lg")).toBe("14px");
  await expect(page.getByLabel("What it is called here")).toHaveValue("Nordlys Findings");
});

test("people start in the organisation's appearance until they choose one", async ({ browser, baseURL, playwright }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const start = async (colorMode: string) => expect((await admin.patch("/api/settings", { data: { colorMode } })).ok()).toBe(true);
  // What the page looks like while it is being read, before any of the app runs.
  const context = await browser.newContext({ baseURL, storageState: storageFor("tester"), colorScheme: "light" });
  const someone = await context.newPage();
  await someone.addInitScript(() => document.addEventListener("DOMContentLoaded", () => ((window as unknown as { first: boolean }).first = document.documentElement.classList.contains("dark"))));
  const dark = async () => {
    await someone.goto("/");
    const first = await someone.evaluate(() => (window as unknown as { first: boolean }).first);
    await expect(someone.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await someone.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(first);
    return first;
  };
  expect(await dark()).toBe(false);
  await start("dark");
  expect(await dark()).toBe(true);
  await start("system");
  expect(await dark()).toBe(false);
  await start("dark");
  expect(await dark()).toBe(true);
  await expect(someone.locator("html[data-hydrated]")).toBeAttached();
  // From here on it is their own choice, also when it is what they had.
  await someone.getByRole("button", { name: "Toggle light and dark mode" }).click();
  await expect(someone.locator("html")).not.toHaveClass(/dark/);
  await someone.getByRole("button", { name: "Toggle light and dark mode" }).click();
  await expect(someone.locator("html")).toHaveClass(/dark/);
  await start("light");
  expect(await dark()).toBe(true);
  await context.close();
  await admin.dispose();
});

test("a person chooses text size, spacing and contrast, for themselves", async ({ page, playwright, baseURL }, info) => {
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  await page.goto("/settings/display");
  expect(await size()).toBe(16);
  const muted = await token(page, "muted");
  await page.getByText("Larger", { exact: true }).click();
  await expect.poll(size).toBe(20);
  await page.getByText("Compact", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.getByText("High", { exact: true }).click();
  await expect.poll(() => token(page, "muted")).not.toBe(muted);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: info.outputPath("display.png"), fullPage: true });

  // Kept, and there from the first byte of the page.
  await expect.poll(async () => ((await (await page.request.get("/api/auth/me")).json()) as { display: unknown }).display).toEqual({ textSize: "larger", density: "compact", contrast: "high" });
  const html = await (await page.request.get("/findings")).text();
  expect(html.slice(0, html.indexOf(">", html.indexOf("<html")))).toMatch(/data-text-size="larger"/);
  for (const path of ["/", "/findings", "/engagements", "/settings/account"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.goto("/findings");
  await page.screenshot({ path: info.outputPath("findings-larger.png") });

  // Nobody else sees it.
  const tester = await apiAs(playwright, baseURL!, "tester");
  expect(((await (await tester.get("/api/auth/me")).json()) as { display: unknown }).display).toEqual({ textSize: "standard", density: "comfortable", contrast: "standard" });
  await tester.dispose();
});

test("a report looks the same whatever the app looks like", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-011"]!;
  const look = async () => {
    await page.goto(`/print/${id}?drafts=1`);
    await page.waitForFunction(() => (window as unknown as { __FLAWTRAIL_READY?: unknown }).__FLAWTRAIL_READY, null, { timeout: 45_000 });
    return page.evaluate(() => {
      const seen = [...document.querySelectorAll(".sk-page, .sk-page *")].slice(0, 1500).map((e) => {
        const c = getComputedStyle(e);
        const b = e.getBoundingClientRect();
        return [e.tagName, Math.round(b.width), Math.round(b.height), c.fontFamily, c.fontSize, c.color, c.backgroundColor, c.borderRadius].join(" ");
      });
      return { html: document.documentElement.getAttributeNames().filter((n) => n.startsWith("data-") || n === "class").map((n) => `${n}=${document.documentElement.getAttribute(n)}`), pages: document.querySelectorAll(".sk-page").length, seen };
    });
  };
  const before = await look();
  expect(before.pages).toBeGreaterThan(3);
  expect((await api.patch("/api/settings", { data: { accentColor: "#c2410c", tone: "warm", corners: "round", menuStyle: "colour", typeface: "Lora", colorMode: "dark" } })).ok()).toBe(true);
  expect((await api.patch("/api/account", { data: { textSize: "larger", density: "compact", contrast: "high" } })).ok()).toBe(true);
  expect(await look()).toEqual(before);
  await api.dispose();
});
