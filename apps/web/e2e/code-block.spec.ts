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

test("code in no language is coloured in the report as it is in the editor", async ({ page, playwright, baseURL, isMobile }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const code = `TOKEN=$(curl -s "https://shop.example/login" | jq -r .token) # ${Date.now()}`;
  const steps = { type: "doc", content: [{ type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: code }] }] };
  const made = await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Code in no language ${Date.now()}`, severity: "low", draft: { cvssVector: "", cwe: "", owasp: "", references: [], checks: [], description: null, impact: null, recommendation: null, steps } } });
  const { id } = (await made.json()) as { id: string };
  try {
    await page.goto(`/engagements/${engagementId}/findings/${id}`);
    const editor = page.locator('.ProseMirror[aria-label="Steps to reproduce"]');
    await expect(editor.locator("pre .hljs-string").first()).toHaveText('"https://shop.example/login"');
    await expect(editor.getByLabel("Language").locator("option:checked")).toHaveText("Automatic");
    const parts = (els: Element[]) => els.map((e) => [e.className, e.textContent]);
    const written = await editor.locator("pre [class^=hljs-]").evaluateAll(parts);

    // The pages show beside the editor, which a phone has no room for.
    if (isMobile) return;
    await page.goto(`/engagements/${engagementId}/report`);
    const printed = page.locator(".sk-preview-pages .sk-page:visible pre", { hasText: code });
    await expect(printed).toHaveCount(1);
    expect(await printed.locator("[class^=hljs-]").evaluateAll(parts)).toEqual(written);
    // :// is printed as it was written.
    await expect(printed.locator("code")).toHaveCSS("font-variant-ligatures", "none");
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});
