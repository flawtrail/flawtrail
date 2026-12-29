import { test, expect, expectNoHorizontalOverflow } from "./fixtures";

test("audit dates, export and request context agree", async ({ page, request, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const r = await request.get("/api/activity?action=signed_in&limit=1");
  const { rows: [row] } = await r.json();
  expect(row.request).toMatchObject({ method: "POST", device: expect.any(String) });
  expect(row.ip).toBeTruthy();
  expect(row.metadata).not.toHaveProperty("requestContext");

  await page.goto("/activity?action=signed_in");
  await expect(page.locator("main li").first()).toContainText(row.ip);
  const trigger = page.getByRole("button", { name: /Date range/ });
  await trigger.click();
  const picker = page.getByRole("dialog", { name: "Date range" });
  await picker.getByRole("button", { name: "Last 7 days" }).click();
  const from = await picker.getByLabel("Start date").inputValue();
  const to = await picker.getByLabel("End date").inputValue();
  expect(Date.parse(to) - Date.parse(from)).toBe(6 * 86400000);
  await expectNoHorizontalOverflow(page);
  await expect(picker.getByRole("button", { name: "Apply" })).toBeInViewport({ ratio: 1 });
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(new RegExp("from=" + from + "&to=" + to));
  const href = await page.getByRole("link", { name: "Export CSV" }).getAttribute("href");
  const csv = new URL(href!, page.url());
  const expected = await page.evaluate(([a, b]) => [
    new Date(a + "T00:00:00").toISOString(),
    new Date(b + "T23:59:59.999").toISOString(),
  ], [from, to]);
  expect([csv.searchParams.get("from"), csv.searchParams.get("to")]).toEqual(expected);
  const content = await (await request.get(csv.href)).text();
  expect(content).toMatch(/IP.*Device.*HTTP method/);
  expect(content).toContain(row.ip);
  await page.reload();
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute("href", href!);
  await trigger.click();
  await picker.getByRole("button", { name: "Yesterday" }).click();
  await picker.getByRole("button", { name: "Cancel" }).click();
  await trigger.click();
  await expect(picker.getByLabel("Start date")).toHaveValue(from);
  await picker.getByRole("button", { name: "Clear" }).click();
  await expect(page).toHaveURL(/activity\?action=signed_in$/);
});

test("range selection supports leap dates, reverse order, keyboard and nested forms", async ({ page }) => {
  await page.goto("/engagements");
  await page.getByRole("button", { name: "New engagement" }).click();
  const form = page.getByRole("dialog", { name: "New engagement" });
  await form.getByText("Select date range").click();
  const calendar = page.getByRole("dialog", { name: "Testing window" });
  const start = calendar.getByLabel("Start date");
  const end = calendar.getByLabel("End date");
  await start.fill("2027-02-29");
  await expect(calendar.getByRole("button", { name: "Apply" })).toBeDisabled();
  await start.fill("2028-03-01");
  await calendar.getByRole("button", { name: "March 2028", exact: true }).click();
  await calendar.getByRole("button", { name: "Previous year" }).click();
  await calendar.getByRole("button", { name: "Next year" }).click();
  await calendar.getByRole("button", { name: "Feb", exact: true }).click();
  await calendar.getByRole("button", { name: "29 February 2028" }).click();
  await expect(start).toHaveValue("2028-02-29");
  await expect(end).toHaveValue("2028-03-01");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(start).toHaveValue("2028-02-28");
  await expect(end).toHaveValue("");
  await calendar.getByRole("button", { name: "Apply" }).click();
  await expect(form.getByText(/From 28 Feb 2028/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("component search, preview overrides and single date input", async ({ page, isMobile }) => {
  await page.goto("/library/components");
  await page.getByPlaceholder("Search components").fill("handover");
  await expect(page.getByRole("tab", { name: "All 1" })).toBeVisible();
  await page.getByRole("button", { name: "Handover note", exact: true }).click();
  await page.getByRole("link", { name: "Open designer" }).click();
  if (isMobile) await page.getByRole("button", { name: "Show preview" }).click();
  const preview = page.getByRole("complementary", { name: "Component preview" });
  await preview.getByText("Select date").click();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(preview.locator(".sk-prose")).toContainText("Due");
  await preview.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(preview.locator(".sk-prose")).not.toContainText("Due");
  await expect(page.getByRole("button", { name: /^Save/ })).toBeDisabled();
  await expectNoHorizontalOverflow(page);
});

test("editing while a component save is in flight keeps later edits dirty", async ({ page, isMobile }) => {
  test.skip(isMobile, "Uses desktop keyboard shortcuts");
  await page.goto("/library/components");
  await page.getByRole("button", { name: "Finding count", exact: true }).click();
  await page.getByRole("link", { name: "Open designer" }).click();
  await expect(page.locator(".sk-prose")).toContainText("4 of 4 findings");
  const code = page.locator(".cm-content:visible");
  await code.click();
  await page.keyboard.press("Control+End");
  await page.getByRole("button", { name: /report.engagement.title/ }).click();
  await expect(code).toContainText("{{ report.engagement.title }}");
  // Stub the write so this test never alters the shared starter.
  let finish!: () => void;
  const release = new Promise<void>((resolve) => { finish = resolve; });
  await page.route("**/api/components/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    await release;
    await route.fulfill({ json: { ...route.request().postDataJSON(), updatedAt: new Date().toISOString() } });
  });
  const pending = page.waitForRequest((req) => req.method() === "PUT");
  await page.keyboard.press("Control+s");
  await pending;
  await page.getByRole("button", { name: /report.engagement.lead/ }).click();
  finish();
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Revert" }).click();
  await expect(code).not.toContainText("report.engagement.lead");
  await expect(code).toContainText("report.engagement.title");
});
