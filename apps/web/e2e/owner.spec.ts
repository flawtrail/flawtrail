import { test, expect, expectNoHorizontalOverflow, isMobile } from "./fixtures";
import { storageFor } from "./env";

// A system owner's day: home shows what is waiting, the findings list holds
// only what was released for their systems, and a finding opens read-only
// with the remediation actions instead of the testers' QA.
test.use({ storageState: storageFor("owner") });

test("an owner sees their released findings and can act on them", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Maria/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto("/findings");
  await expect(page.getByRole("heading", { level: 1, name: "My findings" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("link", { name: /Invoices of other customers/ }).first().click();
  await expect(page).toHaveURL(/\/findings\/[^/]+$/);
  await expect(page.getByRole("heading", { name: /Invoices of other customers/ })).toBeVisible();
  // High with a CVSS score of 6.5 is meant, and says so without a pointer to hover with.
  await expect(page.getByText("Raised from CVSS 6.5 Medium")).toBeVisible();
  await expect(page.getByText("Rated higher by the testers.")).toBeVisible();
  // Owners fix; they don't edit the write-up or take part in QA.
  await expect(page.getByRole("button", { name: "Send to QA" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveCount(0);
  const retest = page.getByRole("button", { name: /Accept risk|Request a retest/ }).first();
  await expect(retest).toBeVisible();
  // On a phone they don't have to read all of it to get there.
  const [act, read] = [(await retest.boundingBox())!, (await page.getByRole("heading", { name: "Description" }).boundingBox())!];
  if (isMobile(page)) expect(act.y).toBeLessThan(read.y);
  else expect(act.x).toBeGreaterThan(read.x + 300);
  await expectNoHorizontalOverflow(page);
});

test("an owner can open the delivered report but not the testers' workspace", async ({ page }) => {
  await page.goto("/engagements");
  await page.getByRole("link", { name: /Customer portal/ }).first().click();
  const tabs = page.getByRole("navigation", { name: "Engagement" });
  await expect(tabs.getByRole("link", { name: /Report/ })).toBeVisible();
  await expect(tabs.getByRole("link", { name: /Triage/ })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: /Journal/ })).toHaveCount(0);
  // On a phone too, the titles of their findings have room.
  const title = page.getByRole("region", { name: "Your findings" }).getByRole("link", { name: /Invoices of other customers/ });
  expect((await title.boundingBox())!.width).toBeGreaterThan(180);
  await tabs.getByRole("link", { name: /Report/ }).click();
  await expect(page.getByRole("button", { name: "Download PDF", exact: true })).toBeVisible();
});
