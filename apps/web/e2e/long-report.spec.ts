import type { Page } from "@playwright/test";
import { test, expect, hydrated, isMobile } from "./fixtures";
import { apiAs } from "./helpers";

// A report of more than fifty pages, opened from another tab of its engagement and written in.

const COUNT = 40;
const words = (n: number, says: string) => `${says} ${"The refund endpoint accepts the session of another merchant. ".repeat(n)}`.trim();
const doc = (...texts: string[]) => ({ type: "doc", content: texts.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) });

const sheet = ".sk-preview .sk-paged > .sk-page";
/** The pages there are, when all of them are. */
async function allPages(page: Page): Promise<number> {
  const said = page.getByRole("region", { name: "Page preview" }).getByText(/^\d+ pages$/);
  await expect(said).toBeVisible({ timeout: 30_000 });
  return parseInt(await said.innerText());
}

test("a long report shows its first pages at once, and writing makes only the changed ones again", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "there is no page preview on a phone");
  const api = await apiAs(playwright, baseURL!, "admin");
  const { id } = (await (await api.post("/api/engagements", { data: { title: `Long report (e2e ${Date.now()})`, type: "web_app", systemIds: [] } })).json()) as { id: string };
  try {
    for (let i = 1; i <= COUNT; i++) {
      const draft = { cvssVector: "", cwe: "", owasp: "", references: [], description: doc(words(12, `Description ${i}.`), words(12, "")), impact: doc(words(8, "")), steps: doc(words(10, ""), words(10, "")), recommendation: doc(words(8, "")) };
      expect((await api.post(`/api/engagements/${id}/findings`, { data: { title: `Number ${i} of a long report`, severity: "medium", draft } })).ok()).toBe(true);
    }
    const warnings: string[] = [];
    page.on("console", (m) => void (m.type() === "warning" && warnings.push(m.text())));
    await page.goto(`/engagements/${id}/triage`);
    await hydrated(page);
    await page.evaluate((sheet) => {
      const seen: number[] = ((window as unknown as { seen: number[] }).seen = []);
      new MutationObserver(() => {
        const n = document.querySelectorAll(sheet).length;
        if (n !== (seen.at(-1) ?? 0)) seen.push(n);
      }).observe(document.body, { childList: true, subtree: true });
    }, sheet);
    await page.getByRole("link", { name: "Report", exact: true }).click({ delay: 100 });

    const total = await allPages(page);
    expect(total).toBeGreaterThan(50);
    await expect(page.locator(sheet)).toHaveCount(total);
    const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen);
    expect(seen[0], "pages that came first").toBeLessThan(10);
    // The text begins with what isn't a paragraph in more than one section.
    const text = page.locator("[data-section] .ProseMirror[contenteditable=true]");
    await expect(text.first()).toBeVisible();
    expect(warnings.filter((w) => w.includes("TextSelection"))).toEqual([]);

    // Every page says which one it is, and the contents say the same.
    const pages = await page.locator(sheet).evaluateAll((all) => all.map((e) => e.querySelector(".sk-page-footer")?.textContent ?? ""));
    expect(pages.at(-1)).toContain(`${total - 1} / ${total - 1}`);
    const last = page.locator(sheet).filter({ has: page.locator("h1,h2,h3", { hasText: `Number ${COUNT} of a long report` }) });
    const at = await last.first().evaluate((e) => [...e.parentElement!.children].indexOf(e));
    expect(at).toBeGreaterThan(20);
    await expect(page.locator(`${sheet} .sk-toc-entry`, { hasText: `Number ${COUNT} of` }).locator(".sk-toc-page")).toHaveText(String(at));

    // Writing: the other pages are the ones that were there.
    await page.locator(sheet).evaluateAll((all) => all.forEach((e) => e.setAttribute("data-was-here", "")));
    await text.first().locator("p").first().click({ delay: 100, position: { x: 4, y: 8 } });
    await page.keyboard.type("Brinefox pays its own refunds. ");
    await expect(page.locator(sheet, { hasText: "Brinefox pays its own refunds." })).toHaveCount(1);
    expect(await page.locator(`${sheet}:not([data-was-here])`).count()).toBeLessThan(5);
    await expect(page.locator(sheet)).toHaveCount(total);
  } finally {
    await api.delete(`/api/engagements/${id}`);
    await api.dispose();
  }
});

test("a very long word in the title stays on the cover", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "there is no page preview on a phone");
  const api = await apiAs(playwright, baseURL!, "admin");
  const { id } = (await (await api.post("/api/engagements", { data: { title: `Test of ${"Betalingsformidling".repeat(6)} ${Date.now()}`, type: "web_app", systemIds: [] } })).json()) as { id: string };
  try {
    await page.goto(`/engagements/${id}/report`);
    const title = page.locator(`${sheet} .sk-cover-title`);
    await expect(title).toBeVisible();
    expect(await title.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  } finally {
    await api.delete(`/api/engagements/${id}`);
    await api.dispose();
  }
});
