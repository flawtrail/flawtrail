import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

/** The period control above the charts (the page has other segmented controls). */
const period = (page: Page, label: string) => page.getByRole("radiogroup").filter({ hasText: "All time" }).getByText(label, { exact: true });

test("the period control reloads the figures", async ({ page }) => {
  await page.goto("/insights");
  await period(page, "12 months").click();
  await expect(page.getByText("Figures below cover the last 12 months.")).toBeVisible();
  await expect(page.getByRole("figure").getByText(/Findings released per month, by severity/)).toBeVisible();
  await period(page, "30 days").click();
  await expect(page.getByText("Figures below cover the last 30 days.")).toBeVisible();
});

test("the chart has a table view", async ({ page }) => {
  await page.goto("/insights");
  await period(page, "12 months").click();
  await page.getByRole("figure").getByRole("button", { name: "Table" }).click();
  await expect(page.getByRole("figure").getByRole("table")).toBeVisible();
});

test("CSV exports download as spreadsheet-safe CSV", async ({ request }) => {
  for (const url of ["/api/insights/export", "/api/insights/export?released=1&severity=critical,high", "/api/activity/export"]) {
    const r = await request.get(url);
    expect(r.ok(), url).toBe(true);
    expect(r.headers()["content-type"], url).toContain("text/csv");
    expect(r.headers()["content-disposition"], url).toMatch(/^attachment; filename=/);
    const text = await r.text();
    expect(text.charCodeAt(0), `${url} starts with a BOM`).toBe(0xfeff);
    expect(text.split("\r\n").length, url).toBeGreaterThan(2);
  }
});
