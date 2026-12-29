import type { Locator, Page } from "@playwright/test";
import { storageFor } from "./env";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Desktop window and keyboard interactions");
});

for (const width of [1024, 1280, 1440]) {
  test(`settings directories keep identities and actions readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    for (const path of ["people", "agents", "vendors"]) {
      await page.goto(`/settings/${path}`);
      const table = page.locator("main table").first();
      await expect(table.locator("tr[data-href]").first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const cells = table.locator("tbody td:first-child");
      const clipped = await cells.evaluateAll((items) => items.filter((cell) => {
        const name = cell.querySelector("p");
        return cell.clientWidth < 180 || !name?.clientWidth || name.scrollWidth > name.clientWidth + 1;
      }).map((cell) => cell.textContent));
      expect(clipped).toEqual([]);
      await expect(table.locator("thead th:visible").last()).toBeInViewport({ ratio: 1 });
    }
  });
}

test("a wide screen is used, and no column is squeezed for it", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1200 });
  for (const path of ["engagements", "findings", "systems"]) {
    await page.goto(`/${path}`);
    const table = page.locator("main table").first();
    await expect(table.locator("tr[data-href]").first()).toBeVisible();
    expect((await table.boundingBox())!.width).toBeGreaterThan(1700);
  }
  for (const width of [2560, 1440, 1100]) {
    await page.setViewportSize({ width, height: 1200 });
    await page.goto("/engagements");
    // How far the findings have come is one line: "4 in triage", "Not started".
    const said = page.locator("main tr[data-href]").getByText(/^(\d+ in (triage|review)|Not started)$/);
    await expect(said.first()).toBeVisible();
    for (const box of await said.all().then((all) => Promise.all(all.map((one) => one.boundingBox())))) expect(box!.height).toBeLessThan(24);
    await expectNoHorizontalOverflow(page);
  }
});

test("settings tables reflow as the main sidebar opens and closes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/settings/people");
  const method = page.getByRole("columnheader", { name: "Signs in with" });
  await expect(method).toBeHidden();
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await expect(method).toBeVisible();
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await expect(method).toBeHidden();
  await expect(page.getByText("Aisha Rahman").first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("the title stays where it is from one settings page to the next", async ({ page }) => {
  const menu = page.getByRole("navigation", { name: "Settings", exact: true });
  const title = (name: string) => page.locator("main").getByRole("heading", { level: 1, name, exact: true });
  await page.goto("/settings");
  for (const width of [1280, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await menu.getByRole("link", { name: "Organisation and SLAs" }).click();
    await expect(title("Organisation and SLAs")).toBeVisible();
    const { x, y } = (await title("Organisation and SLAs").boundingBox())!;
    // A form, a form with something beside it, lists, and the customers, that are outside Settings as well.
    for (const name of ["Appearance", "Report themes", "People", "Groups", "Customers", "Agents and API keys", "Email", "Status", "Sign-in"]) {
      await menu.getByRole("link", { name, exact: true }).click();
      await expect(title(name)).toBeVisible();
      const box = (await title(name).boundingBox())!;
      expect({ x: box.x, y: box.y }, `${name} at ${width} px`).toEqual({ x, y });
      await expect(menu.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
      await expectNoHorizontalOverflow(page);
    }
  }
});

test("customers opened from settings stay there, and from the main menu they don't go there", async ({ page, browser, baseURL }) => {
  const menu = page.getByRole("navigation", { name: "Settings", exact: true });
  const heading = page.locator("main").getByRole("heading", { level: 1 });
  for (const [at, inSettings] of [["/settings/customers", true], ["/customers", false]] as const) {
    const framed = async () => {
      await expect(menu).toBeVisible({ visible: inSettings });
      if (inSettings) await expect(menu.getByRole("link", { name: "Customers" })).toHaveAttribute("aria-current", "page");
    };
    await page.goto(at);
    await framed();
    await page.locator("main").getByRole("link", { name: /^Fjellnett/ }).filter({ visible: true }).click();
    await expect(heading).toHaveText("Fjellnett");
    await expect(page).toHaveURL((url) => url.pathname.startsWith(`${at}/`));
    await framed();
    // The way back is over the name.
    await page.locator("main .sk-app-page").getByRole("link", { name: "Customers", exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === at);

    // A new one opens on the same side, and so does the list when it is gone again.
    const name = `Side ${Date.now().toString(36)}`;
    await page.getByRole("button", { name: "New customer" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Add customer" }).click();
    await expect(heading).toHaveText(name);
    await expect(page).toHaveURL((url) => url.pathname.startsWith(`${at}/`));
    await framed();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
    await expect(page).toHaveURL((url) => url.pathname === at);
    await framed();
  }
  // Who doesn't manage customers gets the same page without the menu for it.
  const theirs = await browser.newContext({ baseURL, storageState: storageFor("tester") });
  const other = await theirs.newPage();
  await other.goto("/settings/customers");
  await expect(other).toHaveURL((url) => url.pathname === "/customers");
  await theirs.close();
});

test("a wrapped checklist item grows with unsaved text and its actions stay reachable", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.goto("/library/checklists");
  await page.locator("tr[data-href]").first().click();
  const row = page.locator("tr[data-row]").first();
  const item = row.getByRole("textbox", { name: "Test", exact: true });
  await item.fill("An unsaved checklist entry with several words that should stay visible as the window changes size. ".repeat(2));
  for (const width of [1024, 1440, 1120]) {
    await page.setViewportSize({ width, height: 720 });
    await expect.poll(() => item.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect(row.getByRole("button", { name: "Remove item" })).toBeInViewport({ ratio: 1 });
  }
});

test("a short laptop window keeps the dialog header and footer visible", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto("/engagements");
  await page.getByRole("button", { name: "New engagement" }).click();
  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Create engagement" });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await dialog.locator("textarea").last().scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("the filters and status labels fit beside the sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.goto("/findings");
  await page.getByRole("button", { name: /^Filters/ }).click();
  const filters = page.locator("#extra-filters");
  await expect(filters).toBeVisible();
  const boxes = await filters.locator(":scope > *").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
  for (const [i, box] of boxes.entries()) {
    const before = boxes[i - 1];
    if (before) expect(box.left > before.right || box.top >= before.bottom, `filter ${i + 1} is beside the one before, or on the next line`).toBe(true);
  }
  const wide = await page.locator("tr[data-row] td").evaluateAll((cells) =>
    cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent));
  expect(wide).toEqual([]);
});

test("keyboard selection, focus and Enter agree in the findings table", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.goto("/findings");
  const rows = page.locator("tr[data-row]");
  await rows.first().getByRole("link").focus();
  await page.keyboard.press("j");
  const next = rows.nth(1).getByRole("link");
  await expect(next).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("data-active", "true");
  const href = await next.getAttribute("href");
  await page.keyboard.press("Enter");
  // Full-access readers are redirected from /findings/:id to the same
  // finding inside its engagement. Check the destination after that hop.
  await expect(page).toHaveURL((url) => /^\/engagements\/[^/]+\/findings\/[^/]+$/.test(url.pathname) && url.pathname.endsWith(href!));
});

test("all engagement tabs fit beside navigation and closing report comments restores the preview", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-014"]!;
  await api.dispose();
  await page.goto(`/engagements/${id}/findings`);
  const tabs = page.getByRole("navigation", { name: "Engagement", exact: true });
  // The tabs get icons and more air as there is room, so each width can be the one where they don't fit.
  for (const width of [1440, 1366, 1280, 1100, 1024]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(tabs.getByRole("link", { name: "Settings" })).toBeInViewport({ ratio: 1 });
    await expect.poll(() => tabs.evaluate((el) => el.scrollWidth - el.clientWidth), { message: `${width} px` }).toBe(0);
  }
  await tabs.getByRole("link", { name: "Report" }).click();
  const preview = page.getByRole("region", { name: "Page preview" });
  await expect(preview).toBeVisible();
  await page.getByRole("button", { name: "Comments", exact: true }).click();
  await expect(preview).toBeHidden();
  const scores = page.locator(".sk-rep-sheet .sk-c-scale td, .sk-rep-sheet .sk-c-findings td");
  await expect(scores.first()).toBeVisible();
  expect(await scores.evaluateAll((cells) => cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent))).toEqual([]);
  await page.getByRole("button", { name: "Close report panel" }).click();
  await expect(preview).toBeVisible();
});

test.describe("the page preview of the report", () => {
  let report: string;
  test.beforeAll(async ({ playwright, baseURL }) => {
    const api = await apiAs(playwright, baseURL!, "admin");
    report = `/engagements/${(await engagementIds(api))["PT-26-014"]!}/report`;
    await api.dispose();
  });
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(report);
    await expect(sheet(page)).toBeVisible();
  });

  const preview = (page: Page) => page.getByRole("region", { name: "Page preview" });
  const divider = (page: Page) => page.getByRole("separator", { name: "Resize page preview" });
  const text = (page: Page) => page.locator("main .sk-canvas");
  const sheet = (page: Page) => preview(page).locator(".sk-page:visible").first();
  const width = async (of: Locator) => (await of.boundingBox())!.width;
  const value = async (page: Page) => Number(await divider(page).getAttribute("aria-valuenow"));
  async function drag(page: Page, by: number) {
    const box = (await divider(page).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + 60];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by, y + 20, { steps: 6 });
    await page.mouse.up();
  }

  test("gets wider and narrower with the divider, and its pages with it", async ({ page }) => {
    const [text0, preview0, sheet0] = [await width(text(page)), await width(preview(page)), await width(sheet(page))];
    await drag(page, -60);
    expect(await width(preview(page))).toBeCloseTo(preview0 + 60, 0);
    expect(await width(text(page))).toBeCloseTo(text0 - 60, 0);
    await expect.poll(() => width(sheet(page))).toBeCloseTo(sheet0 + 60, 0);

    // Neither can be made too narrow to use, however far one drags.
    await drag(page, -600);
    expect(await width(text(page))).toBeCloseTo(420, 0);
    await drag(page, 900);
    expect(await width(preview(page))).toBeGreaterThan(280);
    await expectNoHorizontalOverflow(page);

    await divider(page).dblclick();
    await expect.poll(() => width(preview(page))).toBeCloseTo(preview0, 0);
  });

  test("moves with the keyboard, and says how much of the room it has", async ({ page }) => {
    const [least, most] = await Promise.all(["aria-valuemin", "aria-valuemax"].map(async (name) => Number(await divider(page).getAttribute(name))));
    const before = await value(page);
    await divider(page).focus();
    await page.keyboard.press("ArrowLeft");
    expect(await value(page)).toBeGreaterThan(before);
    await page.keyboard.press("ArrowRight");
    expect(await value(page)).toBe(before);
    await page.keyboard.press("End");
    expect(await value(page)).toBe(most);
    await page.keyboard.press("Home");
    expect(await value(page)).toBe(least);
  });

  test("hides, comes back where it was, and is remembered without the page moving", async ({ page }) => {
    await drag(page, -40);
    const wide = await width(preview(page));
    await page.getByRole("button", { name: "Hide page preview" }).click();
    await expect(preview(page)).toBeHidden();
    const show = page.getByRole("button", { name: "Show page preview" });
    await expect(show).toBeFocused();
    await page.reload();
    await expect(show).toBeVisible();
    await expect(preview(page)).toHaveCount(0);

    await show.click();
    await expect(page.getByRole("button", { name: "Hide page preview" })).toBeFocused();
    expect(await width(preview(page))).toBeCloseTo(wide, 0);

    // The page as the server drew it already has the divider in its place.
    await page.addInitScript(() => {
      const seen = ((window as unknown as { seen: number[] }).seen = []) as number[];
      const look = () => {
        const x = document.querySelector('[role="separator"]')?.getBoundingClientRect().x;
        if (x !== undefined && x !== seen.at(-1)) seen.push(x);
        requestAnimationFrame(look);
      };
      look();
    });
    await page.reload();
    await expect(sheet(page)).toBeVisible();
    expect(await width(preview(page))).toBeCloseTo(wide, 0);
    expect(await page.evaluate(() => (window as unknown as { seen: number[] }).seen)).toHaveLength(1);
  });

  test("stays when a component is selected, below what can be set on it", async ({ page }) => {
    const block = page.getByRole("region", { name: "Block", exact: true });
    const press = (name: string) => page.locator(`.ProseMirror .sk-cmp[data-name="${name}"]`).first().click({ delay: 100 });
    await press("scope-table");
    await expect(block.getByRole("switch", { name: "List out-of-scope targets" }).or(block.getByLabel("List out-of-scope targets")).first()).toBeVisible();
    await expect(preview(page)).toBeInViewport();
    // This one has nothing to set.
    await press("attack-paths");
    await expect(page.locator('.sk-cmp[data-name="attack-paths"][data-selected]')).toBeVisible();
    await expect(block).toHaveCount(0);
    await expect(preview(page)).toBeInViewport();
    await press("scope-table");
    await expect(block).toBeVisible();
    await page.locator(".ProseMirror p").first().click({ delay: 100 });
    await expect(block).toHaveCount(0);

    // With room for both, it is in the panel beside the pages.
    await page.setViewportSize({ width: 1440, height: 720 });
    await press("scope-table");
    await expect(page.getByRole("button", { name: "Close report panel" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Block" })).toHaveAttribute("aria-selected", "true");
    await expect(preview(page)).toBeInViewport();
  });

  test("keeps the editor when it opens and closes", async ({ page }) => {
    const title = (await page.getByRole("textbox", { name: "Title of section 1", exact: true }).elementHandle())!;
    await page.getByRole("button", { name: "Hide page preview" }).click();
    await page.keyboard.press("Enter");
    await expect(preview(page)).toBeVisible();
    await page.getByRole("button", { name: "Page preview", exact: true }).click();
    await expect(preview(page)).toBeHidden();
    expect(await title.evaluate((node) => node.isConnected)).toBe(true);
  });
});
