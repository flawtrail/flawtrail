import { test, expect, isMobile } from "./fixtures";

test("Ctrl+K opens the palette and jumps to a page", async ({ page }) => {
  test.skip(isMobile(page), "keyboard shortcut");
  await page.goto("/engagements");
  await expect(page.getByRole("heading", { level: 1, name: "Engagements" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox").or(page.getByPlaceholder(/search|jump/i)).first();
  await expect(input).toBeFocused();
  await page.keyboard.type("Insights");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/insights$/);
});

test("the palette finds a finding by its title", async ({ page }) => {
  test.skip(isMobile(page), "keyboard shortcut");
  await page.goto("/");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("refund another merchant");
  const hit = page.getByRole("option", { name: /Any merchant can refund/ }).first();
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(/\/findings\/[^/]+$/);
});
