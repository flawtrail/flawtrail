import type { Page } from "@playwright/test";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

// Somebody who owns a system asks for a test in Flawtrail. The security team asks
// back, and plans it, which makes the engagement. Whoever asked follows it.

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** Tomorrow's year may not be this one's, so only the day and the month. */
const said = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

async function chooseDay(page: Page, label: string, iso: string) {
  await page.getByLabel(label, { exact: true }).click();
  const calendar = page.getByRole("dialog", { name: label });
  await calendar.getByLabel("Date", { exact: true }).fill(iso);
  await calendar.getByRole("button", { name: "Apply" }).click();
  await expect(calendar).toHaveCount(0);
}

test("somebody asks for a test, the team asks back and plans it, and they see the days", async ({ page, browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const worry = `People share one login on the family plan (e2e ${Date.now()})`;
  const context = await browser.newContext({ storageState: storageFor("owner"), baseURL, viewport: page.viewportSize() ?? undefined });
  let engagement = "";
  let request = "";
  try {
    // ── The owner fills in the form ──
    const own = await context.newPage();
    await own.goto("/systems");
    await hydrated(own);
    await own.getByRole("button", { name: "Ask for a test" }).click();
    await expect(own.getByRole("heading", { name: "Ask for a test", level: 1 })).toBeVisible();
    await own.getByRole("button", { name: "Add", exact: true }).click();
    await own.getByRole("dialog").getByRole("button", { name: /^Mobile app/ }).click();
    await own.getByLabel("What is new or worries you?").fill(worry);
    await expect(own.getByText("Saved as a draft.")).toBeVisible();
    request = new URL(own.url()).searchParams.get("request")!;
    expect(request).toBeTruthy();

    // Closed by mistake: what they wrote is still there, and nobody else has it.
    await own.goto("/engagements?status=asked");
    await hydrated(own);
    expect((await admin.get(`/api/test-requests/${request}`)).status()).toBe(404);
    await own.locator(`[data-ask="${request}"]`).click();
    await expect(own.getByLabel("What is new or worries you?")).toHaveValue(worry);

    // Everything that has to be there is asked for before it goes out.
    await own.getByRole("button", { name: "Send to the security team" }).click();
    await expect(own.getByRole("alert")).toBeVisible();
    await own.getByRole("radiogroup", { name: "Kind of test" }).getByText("Mobile app").click();
    await own.getByRole("radiogroup", { name: "Where" }).getByText("Test environment").click();
    await chooseDay(own, "Needed by", day(80));
    await own.getByRole("combobox", { name: "Does it hold personal data?" }).click();
    await own.getByRole("option", { name: "No", exact: true }).click();
    await own.getByLabel("Cost centre").fill("4410");
    await expectNoHorizontalOverflow(own);
    await own.getByRole("button", { name: "Send to the security team" }).click();
    await expect(own.getByText("With the security team", { exact: true })).toBeVisible();
    await expect(own).toHaveURL(new RegExp(`/ask/${request}$`));

    // ── The team asks back ──
    await page.goto("/engagements?status=asked");
    const inList = page.locator(`[data-ask="${request}"]`);
    await expect(inList).toContainText("Maria Haugen");
    await inList.click();
    const detail = page.getByRole("article", { name: "Mobile app" }).filter({ visible: true });
    await expect(detail.getByText(worry)).toBeVisible();
    await detail.getByRole("button", { name: "Ask a question" }).click();
    await detail.getByLabel("Your question").fill("Is there a test build we can install?");
    await detail.getByRole("button", { name: "Send the question" }).click();
    await expect(inList).toContainText("Waits for them");

    // ── The owner answers ──
    await own.reload();
    await hydrated(own);
    await expect(own.getByText("Waits for you", { exact: true })).toBeVisible();
    await own.getByLabel("Your answer").fill("Yes, in the internal store.");
    await own.getByRole("button", { name: "Send the answer" }).click();
    await expect(own.getByText("With the security team", { exact: true })).toBeVisible();

    // ── The team plans it ──
    await page.goto(`/engagements?status=asked&ask=${request}`);
    await expect(inList).toContainText("Answered");
    await expect(detail.getByText("Yes, in the internal store.")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await detail.getByLabel("Test window").click();
    const calendar = page.getByRole("dialog", { name: "Test window" });
    await calendar.getByLabel("Start date").fill(day(60));
    await calendar.getByLabel("End date").fill(day(67));
    await calendar.getByRole("button", { name: "Apply" }).click();
    await detail.getByRole("combobox", { name: "Lead" }).click();
    await page.getByRole("option", { name: /Ingrid Solberg/ }).click();
    await detail.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: /Jonas Berg.*Free/ }).click();
    await expect(detail.getByText("Jonas Berg, free")).toBeVisible();
    const answer = page.waitForResponse((r) => r.url().endsWith("/plan"));
    await detail.getByRole("button", { name: "Plan the test" }).click();
    engagement = ((await (await answer).json()) as { id: string }).id;
    await expect(page).toHaveURL(new RegExp(`/engagements/${engagement}$`));
    await expect(page.getByRole("heading", { name: "What Maria Haugen asked for" })).toBeVisible();
    await expect(page.getByText(worry)).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // ── The owner sees the days ──
    await own.reload();
    await hydrated(own);
    await expect(own.getByText("Planned", { exact: true })).toBeVisible();
    await expect(own.getByText(/^The test is planned for/)).toContainText(said(day(67)));
    await expect(own.getByText("Ingrid Solberg")).toBeVisible();
    await expect(own.getByRole("button", { name: "Withdraw" })).toHaveCount(0);
    await expectNoHorizontalOverflow(own);
    expect((await owner.get(`/api/engagements/${engagement}`)).status()).toBe(404);
  } finally {
    // Without its engagement the request waits again, so it is withdrawn too. What was never sent is only a draft.
    if (engagement) await admin.delete(`/api/engagements/${engagement}`);
    if (request && !(await owner.post(`/api/test-requests/${request}/withdraw`)).ok()) await owner.delete(`/api/test-requests/${request}`);
    await context.close();
  }
});

test("an administrator decides who can ask, and what they are asked", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const owner = await apiAs(playwright, baseURL!, "owner");
  type Settings = { askOwners: boolean; askQuestions: { question: string }[] };
  const before = (await (await admin.get("/api/settings")).json()) as Settings;
  const question = `Which supplier runs it? (e2e ${Date.now()})`;
  try {
    await page.goto("/settings/asking");
    await page.getByRole("button", { name: "Add a question" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a question" });
    await dialog.getByLabel("Question").fill(question);
    await dialog.getByRole("combobox", { name: "Answer" }).click();
    await page.getByRole("option", { name: "A choice" }).click();
    await dialog.getByLabel("Answers to choose from").fill("Ourselves\nSomebody else");
    await dialog.getByRole("button", { name: "Add the question" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: question })).toContainText("A choice of 2.");
    await expectNoHorizontalOverflow(page);

    await page.getByRole("button", { name: "See the form" }).click();
    await expect(page.getByRole("combobox", { name: `${question} (optional)` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send to the security team" })).toHaveCount(0);

    // Off again: the owner can't ask any more, whatever they send.
    expect((await owner.get("/api/test-requests/form")).status()).toBe(200);
    await page.goto("/settings/asking");
    await page.getByText("System owners", { exact: true }).click();
    await expect.poll(async () => (await owner.get("/api/test-requests/form")).status()).toBe(403);
  } finally {
    await admin.patch("/api/settings", { data: { askOwners: before.askOwners, askQuestions: before.askQuestions } });
  }
});
