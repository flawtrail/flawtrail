import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// What a section is, whatever it is called, and the components that a theme brings into its
// reports: somebody picks them with {{, and hears of the ones another theme doesn't have.

const THEME = "E2E theme with components";
const BOX = '<div class="box"><strong>{{ title }}</strong> with {{ report.findings.length }} findings, for {{ report.engagement.title }}</div>';
let theme = "";
let id = "";

async function setComponents(api: APIRequestContext, components: Record<string, object>) {
  const now = (await (await api.get(`/api/themes/${theme}`)).json()) as { draft: { code: { components?: object } | null }; revision: string };
  const draft = { ...now.draft, code: { templates: {}, styles: "", settings: { groups: [] }, ...now.draft.code, components } };
  const saved = await api.patch(`/api/themes/${theme}`, { data: { draft, revision: now.revision } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const { revision } = (await saved.json()) as { revision: string };
  const r = await api.post(`/api/themes/${theme}/publish`, { data: { revision } });
  // The same as what is published already.
  if (r.status() !== 409) expect(r.ok(), await r.text()).toBe(true);
}
const COMPONENTS = {
  "risk-box": { label: "Risk box", description: "The risk in one box. ".repeat(19).trim(), template: BOX, css: ".box { border: 2px solid currentColor; padding: 8px; }", args: [{ key: "title", label: "Title", kind: "text", default: "Risk today" }] },
  "severity-scale": { template: "<p>Our own words about the ratings</p>" },
};

test.beforeEach(async ({ playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const old = ((await (await api.get("/api/themes?archived=1")).json()) as { id: string; name: string }[]).find((t) => t.name === THEME);
  if (old) await api.post(`/api/themes/${old.id}/archive`, { data: { archived: false } });
  theme = old?.id ?? ((await (await api.post("/api/themes", { data: { name: THEME, preset: "nordic" } })).json()) as { id: string }).id;
  await setComponents(api, COMPONENTS);
  const r = await api.post("/api/engagements", { data: { title: `Components (e2e ${Date.now()})`, type: "web_app" } });
  id = ((await r.json()) as { id: string }).id;
  expect((await api.patch(`/api/engagements/${id}`, { data: { themeId: theme } })).ok()).toBe(true);
  for (const status of ["active", "reporting"]) expect((await api.post(`/api/engagements/${id}/status`, { data: { status } })).ok()).toBe(true);
  await api.dispose();
});
test.afterEach(async ({ playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  await api.delete(`/api/engagements/${id}`);
  await api.post(`/api/themes/${theme}/archive`, { data: { archived: true } });
  await api.dispose();
});

async function expectOnScreen(page: Page, menu: Locator) {
  const { width, height } = page.viewportSize()!;
  await expect
    .poll(async () => {
      const b = (await menu.boundingBox())!;
      return b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height;
    })
    .toBe(true);
}
const section = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
const text = (page: Page, title: string) => section(page, title).locator(".ProseMirror");
async function openReport(page: Page) {
  await page.goto(`/engagements/${id}/report`);
  await expect(text(page, "Scope and approach")).toHaveAttribute("contenteditable", "true");
}
/** In a new paragraph after the last words of a section. */
async function newLine(page: Page, title: string) {
  const last = text(page, title).locator(":scope > p").last();
  const { width, height } = (await last.boundingBox())!;
  await last.click({ position: { x: width - 2, y: height - 4 } });
  await page.keyboard.press("Enter");
}
const rolesOf = async (api: APIRequestContext) => ((await (await api.get(`/api/engagements/${id}/report`)).json()) as { sections: { title: string; role: string }[] }).sections.map((s) => s.role);

test("a section says what it is, while somebody goes on writing in it", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  await openReport(page);
  expect(await rolesOf(api)).toEqual(["executive-summary", "scope", "", "findings", "appendix"]);
  await text(page, "Summary of findings").click();
  await newLine(page, "Scope and approach");
  await page.keyboard.type("We looked at the shop.");

  const choose = async (title: string, type: string) => {
    await section(page, title).hover();
    await section(page, title).getByRole("button", { name: `Actions for ${title}` }).click();
    await page.getByRole("menuitem", { name: "Section type" }).click();
    const menu = page.getByRole("menu").last();
    await expect(menu.getByText("For the theme and agents")).toBeVisible();
    await expectOnScreen(page, menu);
    await menu.getByRole("menuitemcheckbox", { name: type, exact: true }).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
  };
  await choose("Scope and approach", "Method");
  await expect.poll(() => rolesOf(api)).toEqual(["executive-summary", "method", "", "findings", "appendix"]);
  await choose("Summary of findings", "Findings");
  await expect.poll(() => rolesOf(api)).toEqual(["executive-summary", "method", "findings", "findings", "appendix"]);

  // The text, its history and the cursor are where they were.
  await expect(text(page, "Scope and approach").locator("p", { hasText: /^We looked at the shop\.$/ })).toBeVisible();
  await text(page, "Scope and approach").getByText("We looked at the shop.").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text(page, "Scope and approach")).not.toContainText("We looked at the shop.");

  await page.reload();
  await section(page, "Scope and approach").hover();
  await section(page, "Scope and approach").getByRole("button", { name: "Actions for Scope and approach" }).click();
  await page.getByRole("menuitem", { name: "Section type" }).click();
  await expect(page.getByRole("menu").last().getByRole("menuitemcheckbox", { name: "Method", exact: true })).toBeChecked();
  await page.getByRole("menu").last().getByRole("menuitemcheckbox", { name: "None", exact: true }).click();
  await expect.poll(() => rolesOf(api)).toEqual(["executive-summary", "", "findings", "findings", "appendix"]);
  await api.dispose();
});

test("{{ offers what the theme brings along, in the report and in its findings, and not in a template", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  await openReport(page);
  await newLine(page, "Scope and approach");
  await page.keyboard.type("{{");
  const list = page.locator(".sk-ed-suggest");
  await expect(list.locator(".sk-ed-suggest-group").first()).toHaveText(THEME);
  await expect(list.getByText("Risk box", { exact: true })).toBeVisible();
  await expectOnScreen(page, list);
  // One that the theme draws its own way is there once, as it is called everywhere.
  await expect(list.getByText("Severity ratings", { exact: true })).toHaveCount(1);
  await page.keyboard.type("risk box");
  await page.keyboard.press("Enter");
  const box = text(page, "Scope and approach").locator('[data-name="theme-risk-box"]').first();
  await expect(box).toContainText("Risk today with 0 findings, for Components (e2e");
  await expect(text(page, "Severity ratings")).toContainText("Our own words about the ratings");
  if (!isMobile(page)) {
    await expect(page.locator(".sk-preview-pages")).toContainText("Risk today with 0 findings");
    await expect(page.locator(".sk-preview-pages")).toContainText("Our own words about the ratings");
  }
  await expectNoHorizontalOverflow(page);

  const { id: finding } = (await (await api.post(`/api/engagements/${id}/findings`, { data: { title: "Open invoices", severity: "high", state: "draft" } })).json()) as { id: string };
  await page.goto(`/engagements/${id}/findings/${finding}`);
  const description = page.locator(".ProseMirror").first();
  await expect(description).toHaveAttribute("contenteditable", "true");
  await description.click();
  await page.keyboard.type("{{risk box");
  await expect(list.getByText("Risk box", { exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(description.locator('[data-name="theme-risk-box"]').first()).toContainText("Risk today with");

  await page.goto("/library/snippets");
  await page.getByRole("button", { name: "New", exact: true }).click();
  const snippet = page.locator(".ProseMirror").first();
  await snippet.click();
  await page.keyboard.type("{{");
  await expect(list.getByText("Severity ratings", { exact: true })).toBeVisible();
  await expect(list.getByText("Risk box", { exact: true })).toHaveCount(0);
  await api.dispose();
});

test("a component that the theme lost says so in its place, and before the report is delivered", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const { sections } = (await (await api.get(`/api/engagements/${id}/report`)).json()) as { sections: { id: string; title: string }[] };
  await openReport(page);
  await newLine(page, "Scope and approach");
  await page.keyboard.type("{{risk box");
  await page.keyboard.press("Enter");
  await expect(text(page, "Scope and approach").locator('[data-name="theme-risk-box"]').first()).toContainText("Risk today");
  await expect.poll(async () => JSON.stringify(((await (await api.get(`/api/engagements/${id}/report`)).json()) as { sections: unknown }).sections)).toContain("theme-risk-box");

  await test.step("the settings say it before another theme is saved", async () => {
    await page.goto(`/engagements/${id}/settings`);
      await page.getByRole("combobox", { name: "Report theme" }).click();
    await page.getByRole("option", { name: "The default theme" }).click();
    const warning = page.getByRole("region", { name: "1 place in this report uses a component that the new theme doesn't have" });
    await expect(warning).toContainText("Your texts stay as they are.");
    await expect(warning.getByRole("listitem")).toHaveText(/Scope and approach\s*risk-box/);
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(warning).toHaveCount(0);
  });

  await setComponents(api, { "severity-scale": COMPONENTS["severity-scale"] });
  await openReport(page);
  const words = "This report's theme has no component called “risk-box”. Use a theme that has it, or delete it here.";
  await expect(text(page, "Scope and approach")).toContainText(words);
  if (!isMobile(page)) await expect(page.locator(".sk-preview-pages")).toContainText(words);

  await page.goto(`/engagements/${id}/report?deliver=1`);
  const dialog = page.getByRole("dialog", { name: "Deliver the report" });
  const warning = dialog.getByRole("region", { name: "1 place uses a component that this report doesn't have" });
  await expect(warning).toContainText("The report shows a note there instead.");
  // It stops nobody.
  await expect(dialog.getByRole("button", { name: /^Deliver version/ })).toBeEnabled();
  await warning.getByRole("button", { name: "Scope and approach" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(`[data-section="${sections[1]!.id}"]`)).toBeInViewport();

  // Back in the theme, it is what it was.
  await setComponents(api, COMPONENTS);
  await openReport(page);
  await expect(text(page, "Scope and approach").locator('[data-name="theme-risk-box"]').first()).toContainText("Risk today");
  await api.dispose();
});
