import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs } from "./helpers";

// Webhooks in Settings, without a receiver: the address is a name that never
// exists (.invalid), so nothing leaves whether or not a worker is running.
// What the worker sends is covered by apps/worker/test.
const URL = "https://hooks.receiver.invalid/services/path-that-is-secret";

test("a webhook can be created, tested, changed and deleted", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const name = `e2e webhook ${Date.now()}`;
  try {
    await page.goto("/settings/webhooks");
    await page.getByRole("button", { name: "New webhook" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill(name);

    // An internal address is refused where it was typed.
    await dialog.getByLabel("Address").fill("https://169.254.169.254/latest");
    await dialog.getByRole("button", { name: "Create webhook" }).click();
    await expect(dialog.getByText(/internal network/)).toBeVisible();
    await dialog.getByLabel("Address").fill(URL);
    await expect(dialog.getByText(/internal network/)).toHaveCount(0);

    // "Only some" with nothing chosen can't be saved: it would read as "every".
    await dialog.getByText("Only some", { exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Create webhook" })).toBeDisabled();
    await dialog.getByRole("button", { name: /^Reports/ }).click();
    await dialog.getByText("Delivered report").click();
    await dialog.getByRole("button", { name: "Choose all of Remediation" }).click();
    await dialog.getByRole("button", { name: "Create webhook" }).click();

    // The secret shows once.
    await expect(page.getByText("Copy the signing secret now")).toBeVisible();
    const secret = (await page.locator("[data-secret]").innerText()).trim();
    expect(secret).toMatch(/^whsec_[\w-]{43}$/);
    await page.getByRole("button", { name: "Done" }).click();
    const listed = await (await admin.get("/api/webhooks")).text();
    expect(listed).not.toContain(secret);
    expect(listed).not.toContain("enc:v1");

    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("hooks.receiver.invalid");
    await expect(row).not.toContainText("path-that-is-secret");
    await expectNoHorizontalOverflow(page);

    // A test event is queued with a payload to look at.
    await row.getByText(name).click();
    await page.getByRole("button", { name: "Send test event" }).click();
    const delivery = page.locator("[data-delivery]").first();
    await delivery.getByRole("button").first().click();
    await expect(delivery.locator("pre")).toContainText('"event": "ping"');
    await expectNoHorizontalOverflow(page);

    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("dialog", { name: "Edit webhook" }).getByLabel("Address")).toHaveValue(URL);
    await page.getByRole("dialog", { name: "Edit webhook" }).getByLabel("Name").fill(`${name} renamed`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("dialog", { name: `${name} renamed` })).toBeVisible();

    // The audit log names the host, never the full address.
    const audit = await (await admin.get("/api/activity?action=created_webhook,updated_webhook,sent_webhook&limit=20")).text();
    expect(audit).toContain("hooks.receiver.invalid");
    expect(audit).not.toContain("path-that-is-secret");

    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete webhook" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  } finally {
    const left = (await (await admin.get("/api/webhooks")).json()) as { id: string; name: string }[];
    for (const w of left.filter((x) => x.name.startsWith(name))) await admin.delete(`/api/webhooks/${w.id}`);
    await admin.dispose();
  }
});

test("only people who manage settings reach webhooks", async ({ playwright, baseURL }) => {
  const tester = await apiAs(playwright, baseURL!, "tester");
  expect((await tester.get("/api/webhooks")).status()).toBe(403);
  expect((await tester.post("/api/webhooks", { data: { name: "x", url: URL, events: "all", enabled: false } })).status()).toBe(403);
  expect((await tester.post("/api/webhooks/x/ping")).status()).toBe(403);
  expect((await tester.get("/api/webhooks/x/deliveries")).status()).toBe(403);
  await tester.dispose();
});
