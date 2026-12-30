import { test, expect } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Spelling and grammar in a finding, with a real LanguageTool server. Skipped
// when the app under test has none (LANGUAGETOOL_URL). The finding is deleted
// afterwards.
test("mistakes are marked, corrected and ignored, and checking can be turned off", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const me = (await (await admin.get("/api/auth/me")).json()) as { spelling?: { languages: string[] } };
  test.skip(!me.spelling?.languages.includes("en"), "LANGUAGETOOL_URL isn't set");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const created = await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Spelling check (e2e ${Date.now()})` } });
  const { id } = (await created.json()) as { id: string };
  const saved = async () => JSON.stringify(((await (await admin.get(`/api/findings/${id}`)).json()) as { description: unknown }).description);
  try {
    const sent: string[] = [];
    page.on("request", (r) => r.url().endsWith("/api/spelling") && sent.push((r.postDataJSON() as { text: string }).text));
    await page.goto(`/engagements/${engagementId}/findings/${id}`);
    const description = page.locator('.ProseMirror[aria-label="Description"]');
    const marks = description.locator(".sk-ed-issue");
    await expect(description).toHaveAttribute("spellcheck", "false");
    await description.click();
    await page.keyboard.type("The aplication at portal.example is vulnerable to SSRF. This is a issue for Fjordkraftverk. Ask Ingrid Solberg.");

    // The mistakes, not the security term or the name of somebody in the team, and the host name is never sent.
    await expect(marks).toHaveText(["aplication", "a", "Fjordkraftverk"]);
    expect(sent.join()).not.toContain("portal.example");

    // With the mouse, the caret stays in the text; the correction is an edit like any other.
    await marks.first().click();
    const popover = page.getByRole("dialog");
    await expect(popover).toContainText("Spelling mistake");
    await expect(description).toBeFocused();
    await popover.getByRole("button", { name: "application", exact: true }).click();
    await expect(description).toContainText("The application at portal.example");

    // With the keyboard: F7 steps to the next one, Enter takes the suggestion.
    await page.keyboard.press("F7");
    await expect(popover.getByRole("button", { name: "an", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(description).toContainText("This is an issue");
    await expect(marks).toHaveText(["Fjordkraftverk"]);

    await marks.first().click();
    await popover.getByRole("button", { name: "Ignore" }).click();
    await expect(marks).toHaveCount(0);

    // Only words are saved, no marks; the ignored word stays ignored.
    await expect.poll(saved).toContain("This is an issue for Fjordkraftverk.");
    expect(await saved()).not.toContain("sk-ed-issue");
    await page.reload();
    await description.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Teh end.");
    await expect(marks).toHaveText(["Teh"]);

    // Off: no marks, and the browser's own checker is back. That lasts.
    await page.getByRole("button", { name: "More actions" }).last().click();
    await page.getByRole("menuitemcheckbox", { name: "Check spelling" }).click();
    await expect(marks).toHaveCount(0);
    await expect(description).toHaveAttribute("spellcheck", "true");
    await page.reload();
    await expect(description).toHaveAttribute("spellcheck", "true");
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("system owners can't use the checker", async ({ playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  expect((await owner.post("/api/spelling", { data: { text: "teh", language: "en" } })).status()).toBe(403);
  expect(((await (await owner.get("/api/auth/me")).json()) as { spelling: { languages: string[] } }).spelling.languages).toEqual([]);
  await owner.dispose();
});
