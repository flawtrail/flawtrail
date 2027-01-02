import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { test, expect, isMobile } from "./fixtures";
import { apiAs, engagementIds, everyPage, goInApp } from "./helpers";

// What only shows when somebody uses the app by hand: a finger is down for a moment before it
// comes up, an engagement is empty, and one page comes after another.

test.beforeEach(({ page }) => test.skip(isMobile(page), "The same buttons, tabs and pages"));

let admin: APIRequestContext;
let empty: string;
let seeded: string;
test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  seeded = (await engagementIds(admin))["PT-26-014"]!;
  empty = ((await (await admin.post("/api/engagements", { data: { title: "Harbour notices", type: "web_app" } })).json()) as { id: string }).id;
});
test.afterAll(async () => {
  await admin.delete(`/api/engagements/${empty}`);
  await admin.dispose();
});

/** Down, a tenth of a second, up. Without it a menu that closes when the finger comes up looks fine. */
const press = (what: Locator) => what.click({ delay: 100 });

/**
 * How many menus, lists, dialogs and panels are open once nothing moves any more. One inside another
 * counts once. With `more` it first waits for one more than that, as some ask the server first.
 */
const open = (page: Page, more = -1) =>
  page.evaluate(async (more) => {
    const layers = "[role=menu],[role=listbox],[role=dialog],[role=alertdialog]";
    const now = () => [...document.querySelectorAll(layers)].filter((e) => e.checkVisibility({ visibilityProperty: true }) && e.getAttribute("data-state") !== "closed" && !e.parentElement?.closest(layers)).length;
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    for (let i = 0; more >= 0 && now() <= more && i < 60; i++) await wait(30);
    await wait(50);
    await Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null)));
    await wait(30);
    return now();
  }, more);

/** Whether a press in the middle of it lands on it. */
const free = (what: Locator) =>
  what.evaluate((e) => {
    const { left, top, width, height } = e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });

/** Goes on to another page, and waits until the one before is gone: it stays while the next one loads. */
async function move(page: Page, to: string, go: () => Promise<unknown>) {
  if (new URL(page.url()).pathname === to) return;
  await page.evaluate(() => {
    // An editor that fills the window is no .sk-app-page. What is around the pages of an engagement comes first, and stays.
    const before = document.querySelector("main .sk-app-page") ?? [...document.querySelectorAll("main .h-full")].at(-1);
    if (!before) throw new Error(`Nothing to tell ${location.pathname} by`);
    before.setAttribute("data-before", "");
  });
  await go();
  await page.waitForURL((u) => u.pathname === to, { timeout: 15_000 });
  await expect(page.locator("[data-before]")).toHaveCount(0);
  await open(page);
}

test("a button opens one thing, that stays open when the finger comes up", async ({ page }) => {
  test.setTimeout(180_000);
  const said: string[] = [];
  page.on("console", (m) => {
    // The editors leave their connection when somebody goes on before it stands.
    if (m.type() === "warning" && !/WebSocket is closed before/.test(m.text())) said.push(`${new URL(page.url()).pathname}: ${m.text().split("\n")[0]}`);
  });

  // Signed out or printed, or the frame around the others. A plugin's screens have their own tests.
  const pages = await everyPage(admin, seeded, /^(login|new-password|second-step|oauth|shared|print|settings\.vue$|plugins|settings\/plugins\/\[id\]|engagements\/\[id\]\.vue$|engagements\/\[id\]\/plugins)/);
  const tabs = pages.filter((p) => p.startsWith(`/engagements/${seeded}`) && !/findings\/./.test(p)).map((p) => p.replace(seeded, empty));
  // What makes something at once, opens a row, a field or a form in the page itself, or asks for a file.
  const AT_ONCE = /^\s*(New|New path|New role|Import|Add (section|a target|an exclusion|target|tag|link|reference|note|item))\s*$/;
  const menus = page.locator("main").locator("button[aria-haspopup]:visible:enabled, [role=combobox][aria-haspopup]:visible");
  const dialogs = page.locator("main").locator("button:not([aria-haspopup]):visible:enabled").filter({ hasText: /^\s*(New|Add|Plan|Import|Invite)\b/ }).filter({ hasNotText: AT_ONCE });

  await page.goto("/");
  let pressed = 0;
  const known = new Set<string>();
  for (const path of [...tabs, ...pages]) {
    // Nothing was changed there, so no page asks whether to save first.
    await move(page, path, () => goInApp(page, path));

    for (const button of [...(await menus.all()), ...(await dialogs.all())]) {
      const { label, look } = await button.evaluate((e) => ({ label: (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim(), look: e.className }));
      // The menu of a row is the same in every row, and the header of an engagement on every tab.
      const same = `${look} ${label.replace(/\d+/g, "").slice(0, 12)}`;
      if (known.has(same)) continue;
      known.add(same);
      await press(button);
      expect.soft(await open(page, 0), `${path}: "${label}" opens one thing`).toBe(1);
      await page.keyboard.press("Escape");
      expect.soft(await open(page), `${path}: "${label}" is closed by Escape`).toBe(0);
      pressed++;
    }
  }
  expect(pressed).toBeGreaterThan(80);
  expect(said, "warnings in the console").toEqual([]);
});

/** Where the content of the page begins and ends. Null: it fills the window in its own way. */
const edges = (page: Page) =>
  page.evaluate(() => {
    const column = [...document.querySelectorAll("main .sk-app-page > *")].find((e) => e.getBoundingClientRect().height > 0);
    if (!column) return null;
    const { left, right } = column.getBoundingClientRect();
    const { paddingLeft, paddingRight } = getComputedStyle(column);
    return `${Math.round(left + parseFloat(paddingLeft))} to ${Math.round(right - parseFloat(paddingRight))}`;
  });

test("nothing jumps to the side between tabs, settings and the library", async ({ page }) => {
  // These two have a list beside the text, and the report has its pages in the middle.
  const OWN = /\/(report|triage|snippets)$/;
  const follow = async (start: string, links: Locator) => {
    await page.goto(start);
    const found: Record<string, string | null> = {};
    for (const to of await links.evaluateAll((all) => [...new Set(all.filter((a) => a.checkVisibility()).map((a) => a.getAttribute("href")!))])) {
      if (OWN.test(to)) continue;
      await move(page, to, () => press(links.and(page.locator(`[href="${to}"]`)).first()));
      found[to] = await edges(page);
    }
    return found;
  };
  const same = (found: Record<string, string | null>, least: number) => {
    expect(Object.keys(found).length).toBeGreaterThanOrEqual(least);
    expect(found).toEqual(Object.fromEntries(Object.keys(found).map((to) => [to, Object.values(found)[0]])));
  };

  const tabs = await follow(`/engagements/${seeded}`, page.getByRole("navigation", { name: "Engagement" }).getByRole("link"));
  await page.goto(`/engagements/${seeded}/journal`);
  for (const name of ["Leads", "Activity log", "Notes"]) {
    await press(page.locator("main label").filter({ hasText: name }).first());
    await open(page);
    tabs[`journal, ${name}`] = await edges(page);
  }
  same(tabs, 9);
  same(await follow("/settings", page.getByRole("navigation", { name: "Settings" }).getByRole("link")), 20);
  same(await follow("/library/templates", page.getByRole("navigation", { name: "Main" }).locator("a[href^='/library/']")), 5);
});

/** Nothing lies over it. What is under a dialog takes no presses, so a press goes through and proves nothing. */
const onTop = (what: Locator) =>
  what.evaluate((e) => {
    const all = document.head.appendChild(document.createElement("style"));
    all.textContent = "* { pointer-events: auto !important }";
    const { left, top, width, height } = e.getBoundingClientRect();
    const seen = document.elementFromPoint(left + width / 2, top + height / 2);
    all.remove();
    return e.contains(seen);
  });

test("a dialog that opens from a side panel lies on top of it, the second time too", async ({ page }) => {
  // Not a real key, so that the seeded agent stays as it is.
  await page.route("**/api/agents/*/tokens", (r) => r.fulfill({ status: 201, json: { id: "none", name: "Second key", secret: "not-a-key", rights: [], reach: "teams", inventoryOf: [], expiresAt: null } }));
  await page.goto("/settings/agents");
  await press(page.getByRole("button", { name: "Recon agent", exact: true }));
  const panel = page.getByRole("dialog", { name: "Recon agent", exact: true });
  for (let time = 0; time < 2; time++) {
    await press(panel.getByRole("button", { name: "Add API key" }));
    const create = page.getByRole("dialog", { name: "New API key for Recon agent" }).getByRole("button", { name: "Create API key" });
    await expect(create).toBeVisible();
    await open(page);
    expect(await onTop(create)).toBe(true);
    await press(create);
    const made = page.getByRole("dialog", { name: "Copy your API key" });
    await press(made.getByRole("button", { name: "Done" }));
    await expect(made).toBeHidden();
    await expect(panel).toBeVisible();
  }
});

test("a message doesn't lie on the button that it asks for", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/engagements/${seeded}/scope`);
  await press(page.getByRole("button", { name: "Add a target" }).last());
  await page.keyboard.type("harbour.example");
  await goInApp(page, `/engagements/${seeded}/checklists`);
  const message = page.getByText("Your scope changes aren't saved");
  await expect(message).toBeVisible();
  await open(page);
  expect(await free(page.getByRole("button", { name: "Save scope" }))).toBe(true);
  // It is gone with what it is about, not when its time is up.
  await press(page.getByRole("button", { name: "Discard" }));
  await expect(message).toBeHidden({ timeout: 2000 });
});
