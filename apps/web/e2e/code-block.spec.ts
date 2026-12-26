import { expect, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// A raw HTTP request in a code block is coloured while it is written, and the
// language can be chosen.
test("a code block with an HTTP request is coloured", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const { id } = (await (await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Code block ${Date.now()}` } })).json()) as { id: string };
  try {
    await page.goto(`/engagements/${engagementId}/findings/${id}`);
    const steps = page.locator('.ProseMirror[aria-label="Steps to reproduce"]');
    await steps.click();
    await page.keyboard.type("```http ");
    await page.keyboard.type("POST /v2/refunds HTTP/1.1");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Host: pay.example");
    await expect(steps.locator("pre .hljs-keyword")).toHaveText("POST");
    await expect(steps.locator("pre .hljs-attr")).toHaveText("Host");
    const language = steps.getByLabel("Language");
    await expect(language).toHaveValue("http");
    await expect(language.locator("option:checked")).toHaveText("HTTP");
    const colour = (cls: string) => steps.locator(`pre ${cls}`).first().evaluate((el) => getComputedStyle(el).color);
    expect(await colour(".hljs-keyword")).not.toBe(await colour("code"));
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});
