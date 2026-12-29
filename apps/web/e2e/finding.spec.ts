import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// A tester writes a finding: create it, write the description (live, saved
// without a save button), come back to it, and send it to QA. The finding is
// deleted afterwards.
test("a tester writes a finding and sends it to QA", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const { total } = ((await (await admin.get(`/api/engagements/${engagementId}`)).json()) as { findings: { total: number } }).findings;
  const title = `Meter readings cached by a shared proxy (e2e ${Date.now()})`;
  let findingId = "";
  try {
    await page.goto(`/engagements/${engagementId}/findings`);
    await page.getByRole("button", { name: /New finding/ }).first().click();
    await page.getByRole("menuitem", { name: /Blank finding/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByRole("button", { name: "Create finding" }).click();
    await expect(page).toHaveURL(/\/findings\/[^/?]+$/);
    findingId = page.url().split("/").pop()!;
    await expect(page.getByRole("navigation", { name: "Engagement" }).getByRole("link", { name: /^Findings/ })).toHaveText(new RegExp(`${total + 1}$`));

    const description = page.locator('.ProseMirror[aria-label="Description"]');
    await description.click();
    await page.keyboard.type("Responses from /v2/readings carry Cache-Control: public, so the CDN serves one customer's readings to the next.");
    await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();

    await page.reload();
    await expect(description).toContainText("Cache-Control: public");

    // A severity that isn't the one its CVSS score gives says so, until it is.
    await admin.patch(`/api/findings/${findingId}`, { data: { severity: "low", cvssVector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N" } });
    await page.reload();
    await expect(page.getByText("Lowered from CVSS 6.5 Medium")).toBeVisible();
    await page.getByRole("button", { name: "Use Medium" }).click();
    await expect(page.getByText(/(Lowered|Raised) from CVSS/)).toHaveCount(0);
    await expect(page.getByText("Medium CVSS 6.5")).toBeVisible();

    await page.getByRole("button", { name: "Send to QA" }).first().click();
    const advice = page.getByRole("dialog", { name: "Check before you send to QA" });
    await expect(advice.getByText("3 empty sections")).toBeVisible();
    await advice.getByRole("button", { name: "Send anyway" }).click();
    await expect(page.getByText("In review").first()).toBeVisible();
    const saved = (await (await admin.get(`/api/findings/${findingId}`)).json()) as { state: string };
    expect(saved.state).toBe("in_review");
  } finally {
    if (findingId) await admin.delete(`/api/findings/${findingId}`);
    await admin.dispose();
  }
});

test("nothing moves when the editors of an empty finding take their place", async ({ browser, page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const { id } = (await (await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Not written yet ${Date.now()}`, severity: "low" } })).json()) as { id: string };
  try {
    const heights = (on: Page) => on.locator("section.sk-fnarr").evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)));
    // Without scripts, the page stays as the server drew it.
    const still = await browser.newContext({ javaScriptEnabled: false });
    const drawn = await still.newPage();
    await drawn.goto(`/engagements/${engagementId}/findings/${id}`);
    const before = await heights(drawn);
    await still.close();
    expect(before).toHaveLength(4);

    await page.goto(`/engagements/${engagementId}/findings/${id}`);
    await expect(page.locator("section.sk-fnarr .ProseMirror")).toHaveCount(4);
    expect(await heights(page)).toEqual(before);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("the activity still reads well when a finding was deleted", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const made = await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Written by mistake ${Date.now()}`, severity: "low" } });
  const { id } = (await made.json()) as { id: string };
  await admin.post(`/api/findings/${id}/evidence`, { data: { kind: "note", body: "Nothing." } });
  await admin.delete(`/api/findings/${id}`);
  await admin.dispose();

  await page.goto(`/engagements/${engagementId}`);
  const activity = page.getByRole("region", { name: "Activity" }).getByRole("listitem");
  await expect(activity.nth(0)).toContainText("deleted a finding");
  await expect(activity.nth(1)).toContainText("added evidence to a deleted finding");
  await expect(activity.nth(2)).toContainText("created a finding");
});
