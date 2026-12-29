import type { Page } from "@playwright/test";
import { expect, isMobile, test } from "./fixtures";
import { apiAs, engagementIds, goInApp } from "./helpers";

// The app without a mouse, and what somebody hears who doesn't see it: where the
// focus goes, that it shows, and what is said when something happens.

const focused = (page: Page) => page.locator(":focus");
/** Whether the focus is somewhere on the page, past the menus. */
const inPage = (page: Page) => page.evaluate(() => !!document.activeElement?.closest("main"));

test("the first Tab leads past the menus", async ({ page }) => {
  await page.goto("/findings");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the page" });
  await expect(skip).toBeFocused();
  expect((await skip.boundingBox())!.height, "it shows while it has the focus").toBeGreaterThan(24);
  await page.keyboard.press("Enter");
  expect(await inPage(page)).toBe(true);
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press("Tab");
  expect(await inPage(page)).toBe(true);
});

test("after a page change the focus is on the new page, and its name is said", async ({ page }) => {
  await page.goto("/findings");
  const finding = page.locator("main").getByRole("link", { name: /./ }).filter({ hasNot: page.getByRole("img") });
  const link = finding.and(page.locator('a[href^="/findings/"]')).first();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/findings\/\w+/);
  await expect(page).not.toHaveTitle(/^Findings/);
  await expect.poll(() => inPage(page)).toBe(true);
  const said = page.locator(".nuxt-route-announcer");
  await expect(said).toHaveText(await page.title());

  await goInApp(page, "/systems");
  await expect(said).toHaveText(/^Systems/);
});

test("shortcuts of one key can be turned off, for good", async ({ page }) => {
  test.skip(isMobile(page), "there is no keyboard");
  await page.goto("/systems");
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const single = dialog.getByRole("checkbox", { name: "Single-key shortcuts" });
  await expect(single).toBeChecked();
  await single.focus();
  await page.keyboard.press("Space");
  await expect(single).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.reload();
  await page.keyboard.press("?");
  await page.keyboard.press("g");
  await page.keyboard.press("f");
  await page.waitForTimeout(300);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/systems$/);
  // Those with Ctrl go on working.
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");

  await page.goto("/settings/display");
  const setting = page.getByRole("checkbox", { name: "Single-key shortcuts" });
  await expect(setting).not.toBeChecked();
  await setting.focus();
  await page.keyboard.press("Space");
  await expect(setting).toBeChecked();
  await page.locator("main .sk-app-page").focus();
  await page.keyboard.press("g");
  await page.keyboard.press("f");
  await expect(page).toHaveURL(/\/findings$/);
});

test("a tooltip stays while it is pointed at, and goes with Escape", async ({ page }) => {
  test.skip(isMobile(page), "nothing is pointed at there");
  await page.goto("/systems");
  await page.getByRole("button", { name: "Toggle light and dark mode" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toBeVisible();
  await tip.hover();
  await page.waitForTimeout(400);
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
});

test("the row the keys are on has a line around it in a menu", async ({ page }) => {
  await page.goto("/systems");
  if (isMobile(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("navigation", { name: "Main" }).locator("button", { hasText: "Security lead" }).or(page.getByRole("navigation", { name: "Main" }).getByRole("button").last()).last().focus();
  await page.keyboard.press("Enter");
  const row = page.getByRole("menu").locator("[data-highlighted]");
  await page.keyboard.press("ArrowDown");
  await expect(row).toHaveCount(1);
  expect(await row.evaluate((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(e).outlineWidth])).toEqual(["solid", "2px"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  expect(await focused(page).evaluate((e) => e.tagName)).toBe("BUTTON");
});

test("how many the search found is said, and which one Enter opens", async ({ page }) => {
  await page.goto("/systems");
  await page.keyboard.press("Control+k");
  const field = page.getByRole("combobox");
  await field.fill("findings");
  const chosen = async () => page.locator(`[id="${await field.getAttribute("aria-activedescendant")}"]`);
  await expect(await chosen()).toHaveAttribute("aria-selected", "true");
  const first = await field.getAttribute("aria-activedescendant");
  await page.keyboard.press("ArrowDown");
  await expect(field).not.toHaveAttribute("aria-activedescendant", first!);
  await expect(page.getByRole("dialog").getByRole("status").getByText(/^\d+ match/)).toBeAttached();
  await field.fill("qqqqqq");
  await expect(page.getByRole("dialog").getByRole("status").getByText("qqqqqq")).toBeVisible();
});

test("what is wrong with a field is said, and belongs to the field", async ({ page }) => {
  await page.goto("/settings");
  const field = page.getByLabel("Maximum duration");
  await field.fill("0");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toHaveText("Between 1 and 1825 days (five years).");
  await expect(field).toHaveAccessibleDescription("Between 1 and 1825 days (five years).");
});

test("the figures of a chart are there without a mouse, and go with Escape", async ({ page }) => {
  await page.goto("/insights");
  const chart = page.getByRole("figure").filter({ hasText: "Findings released per month" });
  const month = chart.getByRole("img", { name: /in all$/ }).last();
  await month.focus();
  const figures = chart.getByText("critical", { exact: true });
  await expect(figures).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(figures).toBeHidden();
});

/** The last ones have headings that stay at the top, and buttons that stay at the bottom. */
const PLACES = [["/", "Tab"], ["/engagements", "Tab"], ["/settings/account", "Tab"], ["/settings/ai", "Tab"], ["/findings", "Tab"], ["/findings", "Shift+Tab"], ["/activity", "Shift+Tab"]] as const;
test("the focus is never out of sight or under something", async ({ page }) => {
  test.skip(isMobile(page), "there is no keyboard");
  for (const [path, key] of PLACES) {
    await page.goto(path);
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    if (key === "Shift+Tab") await page.getByRole("main").getByRole("link").last().focus();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(key);
      const hidden = await page.evaluate(() => {
        const e = document.activeElement!;
        const b = (e.matches("input[type=radio], input[type=checkbox]") ? (e.closest("label") ?? e) : e).getBoundingClientRect();
        if (e === document.body || b.width < 2) return "";
        const points = [0.1, 0.5, 0.9].map((x) => [b.left + b.width * x, b.top + b.height / 2] as const);
        const seen = points.some(([x, y]) => {
          const top = document.elementFromPoint(x, y);
          return !!top && (e.contains(top) || top.contains(e) || !!top.closest("label")?.contains(e));
        });
        return seen ? "" : e.outerHTML.slice(0, 160);
      });
      expect.soft(hidden, `${path}, after ${i + 1} times ${key}`).toBe("");
    }
  }
});

test("with the colours of the system the focus still shows", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/settings/display");
  const setting = page.getByRole("checkbox", { name: "Single-key shortcuts" });
  await setting.focus();
  const shell = page.locator("label").filter({ has: setting }).locator(":scope, :scope *");
  const lines = await shell.evaluateAll((all) => all.map((e) => getComputedStyle(e)).filter((c) => c.outlineStyle === "solid" && parseFloat(c.outlineWidth) >= 2).length);
  expect(lines).toBeGreaterThan(0);
});

// ── Writing ──

test("the tools for a text are reached with Alt+F10, and Escape goes back", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "there is no keyboard");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagement = (await engagementIds(admin))["PT-26-016"]!;
  const cell = (type: string, text: string) => ({ type, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  const steps = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Choose me" }] },
      { type: "table", content: [{ type: "tableRow", content: [cell("tableHeader", "One"), cell("tableHeader", "Two")] }, { type: "tableRow", content: [cell("tableCell", "1"), cell("tableCell", "2")] }] },
    ],
  };
  const made = await admin.post(`/api/engagements/${engagement}/findings`, {
    data: { title: `By keyboard ${Date.now()}`, severity: "low", draft: { cvssVector: "", cwe: "", owasp: "", references: [], checks: [], description: null, impact: null, recommendation: null, steps } },
  });
  const { id } = (await made.json()) as { id: string };
  try {
    await page.goto(`/engagements/${engagement}/findings/${id}`);
    const text = page.getByRole("textbox", { name: "Steps to reproduce" });
    const tools = page.getByRole("toolbar", { name: "Formatting" });
    // Until the text can be edited together with others, a cursor in it doesn't stay.
    await expect(async () => {
      await text.getByText("Choose me").click();
      await page.keyboard.press("Home");
      await page.keyboard.press("Shift+End");
      await expect(tools).toBeVisible({ timeout: 1_500 });
    }).toPass();
    await page.keyboard.press("Alt+F10");
    await expect(tools.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(tools.getByRole("button", { name: "Bold" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(text.locator("strong")).toHaveText("Choose me");
    await page.keyboard.press("Escape");
    await expect(text).toBeFocused();

    // What "/" finds is named to whoever goes on writing.
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await expect(page.getByRole("listbox", { name: "Insert" })).toBeVisible();
    const chosen = () => text.evaluate((e) => document.getElementById(e.getAttribute("aria-activedescendant") ?? "")?.getAttribute("aria-selected"));
    await expect.poll(chosen).toBe("true");
    const before = await text.getAttribute("aria-activedescendant");
    await page.keyboard.press("ArrowDown");
    await expect(text).not.toHaveAttribute("aria-activedescendant", before!);
    await expect.poll(chosen).toBe("true");
    await page.keyboard.press("Escape");
    await expect(text).not.toHaveAttribute("aria-activedescendant", /./);

    // A column gets wider without its edge being dragged.
    await text.getByText("One").click();
    const column = text.locator("th").first();
    const width = async () => Math.round((await column.boundingBox())!.width);
    const was = await width();
    await page.keyboard.press("Alt+F10");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("toolbar", { name: "Table" }).getByRole("button", { name: "Column" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Wider column" }).click();
    await expect.poll(width).toBeGreaterThan(was + 20);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("the parts of a report that are made by themselves come into view with Shift+Tab too", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "there is no keyboard");
  const admin = await apiAs(playwright, baseURL!, "admin");
  await page.goto(`/engagements/${(await engagementIds(admin))["PT-26-014"]}/report`);
  await expect(page.locator(".ProseMirror[contenteditable=true]").first()).toBeVisible();
  await page.getByRole("button", { name: "Add section" }).last().focus();
  let texts = 0;
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Shift+Tab");
    const seen = await focused(page).evaluate((e) => {
      if (!e.matches(".ProseMirror")) return null;
      const [a, b] = [e.getBoundingClientRect(), e.closest(".sk-scroll")!.getBoundingClientRect()];
      return a.bottom > b.top && a.top < b.bottom;
    });
    if (seen === null) continue;
    texts++;
    expect(seen, `text ${texts} from the end`).toBe(true);
  }
  expect(texts).toBeGreaterThan(3);
});
