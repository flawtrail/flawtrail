import { test, expect, expectNoHorizontalOverflow, hydrated, isMobile } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

test("search works with the navigation closed and appearance persists", async ({ page }) => {
  await page.goto("/");
  if (isMobile(page)) {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("button", { name: "Close navigation" }).click();
  } else {
    await page.getByRole("button", { name: "Hide sidebar" }).click();
  }
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Search workspace" }).click();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await page.keyboard.press("Escape");
  const root = page.locator("html");
  const dark = await root.evaluate((el) => el.classList.contains("dark"));
  await page.getByRole("button", { name: "Toggle light and dark mode" }).click();
  await expect(root).toHaveClass(dark ? /light/ : /dark/);
  await page.reload();
  await expect(root).toHaveClass(dark ? /light/ : /dark/);
  await expectNoHorizontalOverflow(page);
});

test("the task filter switches groups and restores the full list", async ({ page }) => {
  await page.goto("/");
  const queue = page.getByRole("region", { name: /Waiting for you/ });
  const tasks = queue.getByRole("listitem");
  const count = await tasks.count();
  await queue.getByRole("button", { name: "All tasks" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Review", exact: true }).click();
  await expect(queue.getByRole("button", { name: "Review", exact: true })).toBeVisible();
  expect(await tasks.count()).toBeGreaterThan(0);
  expect(await tasks.count()).toBeLessThan(count);
  await queue.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "All tasks" }).click();
  await expect(tasks).toHaveCount(count);
});

test("the open findings chart links to a filter that can be cleared", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "Open findings" }).getByRole("link", { name: /^High/ }).click();
  await expect(page).toHaveURL(/severity=high/);
  const more = page.getByRole("button", { name: /^Filters/ });
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const high = page.getByRole("group", { name: "Severity" }).getByRole("button", { name: /^High/ });
  await expect(high).toHaveAttribute("aria-pressed", "true");
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page).toHaveURL(/\/findings$/);
  await expectNoHorizontalOverflow(page);
});

test("report focus mode keeps the live section and restores the workspace", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-014"]!;
  await api.dispose();
  await page.goto(`/engagements/${id}/report`);
  const title = page.getByRole("textbox", { name: "Title of section 1", exact: true });
  await expect(title).toBeVisible();
  const before = await title.elementHandle();
  const tabs = page.getByRole("navigation", { name: "Engagement", exact: true });
  await page.getByRole("button", { name: "Focus mode", exact: true }).click();
  await expect(tabs).toBeHidden();
  await expect(title).toBeVisible();
  if (isMobile(page)) await page.getByRole("button", { name: "Exit focus mode" }).click();
  else await page.keyboard.press("Escape");
  await expect(tabs).toBeVisible();
  await expect.poll(() => before!.evaluate((node) => node.isConnected)).toBe(true);
  if (isMobile(page)) {
    const more = tabs.getByRole("button", { name: "More engagement tabs" });
    await more.click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    // The report has no bar above it, so the tabs move when the next page is there.
    await expect(page.getByRole("heading", { name: "Details", exact: true })).toBeVisible();
    await more.click();
    await page.getByRole("menuitem", { name: "Report", exact: true }).click();
    await expect(title).toBeVisible();
  } else {
    await page.setViewportSize({ width: 1080, height: 820 });
    const preview = page.getByRole("region", { name: "Page preview" });
    await expect(preview).toBeVisible();
    const comments = page.getByRole("button", { name: "Comments", exact: true });
    await comments.click();
    await expect(preview).toBeHidden();
    await comments.click();
    await expect(preview).toBeVisible();
  }
});

test("due date controls stay inside the settings card at narrow widths", async ({ page }) => {
  await page.goto("/settings");
  const table = page.getByRole("table");
  const row = table.getByRole("row").filter({ hasText: "Critical" });
  const days = row.getByRole("spinbutton");
  await days.fill("3650");
  await days.blur();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 378, 362, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page);
    expect(await table.evaluate((el) => el.offsetWidth <= el.parentElement!.clientWidth)).toBe(true);
    expect(await days.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  const toggle = row.getByRole("checkbox", { name: "Due date for critical findings" }).locator("xpath=..");
  await toggle.click();
  await expect(row.getByText("No due date")).toBeVisible();
  await toggle.click();
  await expect(days).toHaveValue(/3\D?650/);
});

test("the theme designer shows the full name and keeps its actions accessible", async ({ page }) => {
  await page.goto("/settings/themes");
  await page.getByRole("main").getByRole("link", { name: /Nordlys Energi/ }).click();
  const name = page.getByRole("button", { name: "Nordlys Energi", exact: true });
  await expect(name).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page);
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeInViewport({ ratio: 1 });
  }
  await name.click();
  await expect(page.getByRole("dialog", { name: "Theme name" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Versions", exact: true })).toBeVisible();
});

test("one button is filled at a time: the engagement's next step, or what one is looking at", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const ids = await engagementIds(api);
  const { items } = (await (await api.get(`/api/engagements/${ids["PT-26-014"]}/findings`)).json()) as { items: { id: string; state: string }[] };
  await api.dispose();
  const filled = () => page.locator(".sk-button-primary:visible").evaluateAll((all) => all.flatMap((b) => (b.getBoundingClientRect().top < innerHeight ? [(b.getAttribute("aria-label") ?? b.textContent ?? "").trim()] : [])));
  const reporting = `/engagements/${ids["PT-26-014"]}`;
  const active = `/engagements/${ids["PT-26-016"]}`;

  for (const [path, step, button] of [
    [reporting, "Deliver report", "Deliver report"],
    [`${reporting}/report`, "Deliver report", "Deliver report"],
    [`${reporting}/findings/${items.find((f) => f.state === "in_review")!.id}`, "Deliver report", "Approve"],
    [`${reporting}/findings/${items.find((f) => f.state === "draft")!.id}`, "Deliver report", "Send to QA"],
    [`${reporting}/findings/${items.find((f) => f.state === "triage")!.id}`, "Deliver report", "Accept"],
    [active, "Move to reporting", "Move to reporting"],
    [`${active}/findings`, "Move to reporting", "New finding"],
  ] as const) {
    await page.goto(path);
    // It stays where it is, whatever it looks like. Only above a finding on a phone it makes room for the finding's own buttons.
    const next = page.locator(".eng-header").getByText(step, { exact: true }).or(page.locator(".eng-header").getByLabel(step)).first();
    if (isMobile(page) && path.includes("/findings/")) await expect(next, path).toBeHidden();
    else await expect(next, path).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => (await filled()).map((name) => name.startsWith(button)), { message: path }).toEqual([true]);
    await expectNoHorizontalOverflow(page);
  }

  // With some ticked, the button for those takes over from the one for the result beside them.
  if (isMobile(page)) return;
  await page.goto(`${reporting}/triage`);
  await expect.poll(filled).toEqual([expect.stringMatching(/^Accept/)]);
  await page.getByRole("list", { name: "Triage queue" }).getByRole("checkbox").first().check({ force: true });
  await expect.poll(filled).toEqual(["Accept 1"]);
});

test("the triage list is worked through with the keyboard alone", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "There is no keyboard.");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(admin))["PT-26-016"]!;
  await admin.dispose();
  await page.goto(`/engagements/${id}/triage`);
  await hydrated(page);
  const lines = page.getByRole("list", { name: "Triage queue" }).getByRole("listitem");
  const [first, second] = [lines.nth(0).locator("button"), lines.nth(1).locator("button")];
  const preview = page.getByRole("region", { name: "Selected finding" });
  await first.focus();
  await expect(first).toHaveAttribute("aria-current", "true");
  // Tab goes past the box of the next one, and its line shows beside the list.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(second).toBeFocused();
  await expect(preview.getByRole("heading", { name: (await second.innerText()).trim() })).toBeVisible();
  // J and K take the focus along.
  await page.keyboard.press("k");
  await expect(first).toBeFocused();
  await page.keyboard.press("x");
  await expect(lines.nth(0).getByRole("checkbox")).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/engagements/${id}/findings/`));
});
