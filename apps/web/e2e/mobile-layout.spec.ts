import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Exercise both a narrow phone and the usual portrait size with real touch events.
test.use({ hasTouch: true, isMobile: true });
test.beforeEach(async ({ page }, info) => {
  await page.setViewportSize(info.project.name === "mobile" ? { width: 390, height: 844 } : { width: 320, height: 640 });
});

test("templates have readable titles and keep edits when switching panels", async ({ page }) => {
  await page.goto("/library/templates");
  const title = page.locator("tr[data-href] p").first();
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await title.tap();
  const input = page.locator("#tpl-title");
  await input.fill("A local, unsaved change");
  await page.getByText("Classification", { exact: true }).tap();
  await expect(page.getByRole("group", { name: "Severity" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByText("Content", { exact: true }).tap();
  await expect(input).toHaveValue("A local, unsaved change");
});

test("checklist item text, guidance and actions fit without scrolling sideways", async ({ page }) => {
  await page.goto("/library/checklists");
  await page.locator("tr[data-href]").first().tap();
  const item = page.locator("tr[data-row]").first();
  await expect(item.getByRole("textbox", { name: "Test", exact: true })).toBeVisible();
  await item.getByRole("button", { name: /guidance/ }).tap();
  await expect(page.getByRole("textbox", { name: "Guidance" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expect(item.getByRole("button", { name: "Remove item" })).toBeInViewport({ ratio: 1 });
});

test("component preview and editor remain reachable on short screens", async ({ page }) => {
  await page.goto("/library/components");
  await page.getByRole("button", { name: "Handover note", exact: true }).tap();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("dialog").getByRole("link", { name: "Open designer" }).tap();
  await page.getByRole("tab", { name: /Properties/ }).tap();
  await page.getByRole("button", { name: "Show preview" }).tap();
  await expect(page.getByRole("complementary", { name: "Component preview" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Back to editor" }).tap();
  await expect(page.getByRole("tab", { name: /Properties/ })).toHaveAttribute("aria-selected", "true");
});

test("tall creation dialog keeps its actions available while scrolling", async ({ page }) => {
  await page.goto("/engagements");
  await page.getByRole("button", { name: "New engagement" }).tap();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Create engagement" })).toBeInViewport({ ratio: 1 });
  await dialog.locator("textarea").last().scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toBeHidden();
});

test("engagement pages and the report panel fit on a phone", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-014"]!;
  await api.dispose();
  for (const tab of ["findings", "journal", "scope", "settings", "checklists", "report"]) {
    await page.goto(`/engagements/${id}/${tab}`);
    await expectNoHorizontalOverflow(page);
    await expect(page.getByRole("button", { name: "More engagement tabs" })).toBeInViewport({ ratio: 1 });
    if (tab === "findings") await expect(page.getByRole("button", { name: /New finding/ })).toBeInViewport({ ratio: 1 });
    if (tab === "scope") {
      const row = page.locator("[data-scope-row]").first();
      await expect(row.getByRole("button", { name: /^Actions for/ })).toBeVisible();
      expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
  await page.getByRole("button", { name: /^Comments/ }).tap();
  const close = page.getByRole("button", { name: "Close report panel" });
  await close.tap();
  await expect(close).toBeHidden();
});

test("system findings and deadline details are readable inside the page", async ({ page }) => {
  await page.goto("/systems");
  await page.getByRole("link", { name: /Customer portal/ }).first().tap();
  const findings = page.getByRole("region", { name: "Findings", exact: true });
  await expect(findings.getByRole("link").first()).toBeVisible();
  expect(await findings.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.goto("/insights");
  const summary = page.getByRole("region", { name: "Time to fix" });
  await summary.locator("summary").nth(1).tap();
  await expect(summary.locator("details").nth(1).getByText("Median days")).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("a phone's camera takes a picture as evidence, for a door that was open", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const base = `/engagements/${(await engagementIds(api))["PT-26-016"]}/findings`;
  const made = await api.post(`/api${base}`, { data: { title: `The door to the server room is open ${Date.now()}`, severity: "medium" } });
  const { id } = (await made.json()) as { id: string };
  try {
    await page.goto(`${base}/${id}`);
    const region = page.getByRole("region", { name: "Evidence" });
    // One press away on the finding, without the form first.
    const picker = page.waitForEvent("filechooser");
    await region.getByRole("button", { name: "Take a picture", exact: true }).tap();
    const camera = await picker;
    expect(await camera.element().getAttribute("capture")).toBe("environment");
    expect(await camera.element().getAttribute("accept")).toBe("image/*");
    // A phone calls every picture image.jpg.
    await camera.setFiles({ name: "image.jpg", mimeType: "image/jpeg", buffer: Buffer.from(await page.screenshot({ type: "jpeg" })) });
    await expect(region.getByRole("textbox", { name: "Caption" }).first()).toHaveValue(/^Photo \d\d\.\d\d\.\d\d$/);
    await expectNoHorizontalOverflow(page);
    await region.getByRole("button", { name: "Add evidence" }).tap();
    await expect(region.getByRole("img")).toBeVisible();
  } finally {
    await api.delete(`/api/findings/${id}`);
    await api.dispose();
  }
});
