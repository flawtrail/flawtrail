import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { STANDARD_THEME_CODE, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { expectUsable } from "./accessible";
import { apiAs } from "./helpers";

// The components of a report theme in its designer: its own, the built-in ones it
// draws another way, and the same as files. Themes can't be deleted, so one is used
// again and again.

const NAME = "E2E component theme";
const BAND = { label: "Risk band", description: "How bad it is.", icon: "flag", args: [{ key: "heading", label: "Heading", kind: "text" as const, default: "Still open" }], template: "<p>{{ heading }}: {{ report.findings.length }}</p>", css: "p { color: var(--d-primary); }" };
let admin: APIRequestContext;
let id = "";
type Theme = { id: string; name: string; draft: ThemeTokens; revision: string };
const theme = async () => (await (await admin.get(`/api/themes/${id}`)).json()) as Theme;
/** The draft with this code, or with the built-in layout and nothing else. */
async function start(code: Partial<ThemeCode> | null) {
  const { draft } = await theme();
  const r = await admin.patch(`/api/themes/${id}`, { data: { draft: { ...draft, code: code && { ...STANDARD_THEME_CODE, templates: {}, ...code } } } });
  expect(r.ok(), await r.text()).toBe(true);
}
const components = async () => (await theme()).draft.code?.components ?? {};

test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  const old = ((await (await admin.get("/api/themes?archived=1")).json()) as Theme[]).find((t) => t.name === NAME);
  id = old?.id ?? ((await (await admin.post("/api/themes", { data: { name: NAME } })).json()) as Theme).id;
  await admin.post(`/api/themes/${id}/archive`, { data: { archived: false } });
});
test.afterAll(async () => {
  await admin.post(`/api/themes/${id}/archive`, { data: { archived: true } });
  await admin.dispose();
});

const mode = (page: Page, name: "Settings" | "Components" | "Code") => page.getByRole("radiogroup", { name: "Edit" }).getByText(name, { exact: true }).click();
const list = (page: Page) => page.getByRole("region", { name: "Components" });
const paper = (page: Page) => page.getByRole("complementary", { name: "Preview" }).getByRole("group", { name: "Preview" });
/** Replace everything in the open file. */
async function rewrite(editor: Locator, text: string) {
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await editor.press("Delete");
  await editor.page().evaluate((t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("a theme without components gets one from an example, and loses it again", async ({ page }) => {
  test.skip(isMobile(page), "The preview is beside the code on a wider screen");
  await start(null);
  await page.goto(`/settings/themes/${id}`);
  await expect(page.getByRole("radiogroup", { name: "Edit" })).not.toContainText("Code");
  await mode(page, "Components");
  await expect(page.getByText("No components in this theme")).toBeVisible();
  await page.getByRole("button", { name: "New component" }).click();
  const dialog = page.getByRole("dialog", { name: "New component" });
  await dialog.getByRole("button", { name: /^Scope snapshot/ }).click();
  await expect(dialog).toContainText("{{theme-scope-snapshot}}");
  // The name of a built-in one is for the one that replaces it.
  await dialog.getByLabel("Name").fill("Metric");
  await expect(dialog).toContainText("A built-in component has this name");
  await dialog.getByLabel("Name").fill("Theme scope");
  await expect(dialog).toContainText("{{theme-scope}}");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(paper(page)).toContainText("In scope");
  await expect.poll(async () => Object.keys(await components())).toEqual(["scope"]);

  // As it is typed.
  await rewrite(page.getByRole("textbox", { name: "Template" }), "<p>{{ heading }} has {{ report.scope.length }}</p>");
  await page.getByRole("tab", { name: "Properties" }).click();
  for (const remove of ["List exclusions", "Include reasons"]) {
    await page.getByRole("button", { name: new RegExp(remove) }).click();
    await page.getByRole("button", { name: "Remove property" }).click();
  }
  await page.getByRole("button", { name: "Add property" }).click();
  await page.getByLabel("Label").fill("Heading");
  await page.getByLabel("Default", { exact: true }).fill("Kelpie Pay");
  await expect(paper(page)).toContainText(/Kelpie Pay has \d/);
  await page.getByRole("complementary", { name: "Preview" }).getByRole("button", { name: "Properties" }).click();
  await page.getByRole("complementary", { name: "Preview" }).getByLabel("Heading").fill("Nordlys");
  await expect(paper(page)).toContainText(/Nordlys has \d/);
  await expect.poll(async () => (await components()).scope?.args).toMatchObject([{ key: "heading", default: "Kelpie Pay" }]);

  // The layout and its menu are still the built-in ones.
  await mode(page, "Settings");
  await expect(page.getByRole("navigation", { name: "Theme sections" }).getByRole("button")).toHaveCount(13);
  await mode(page, "Components");
  await list(page).getByRole("button", { name: "More options for Theme scope" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(page.getByRole("dialog", { name: "Remove Theme scope?" })).toContainText("No report you can open uses it.");
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No components in this theme")).toBeVisible();
  await expect.poll(async () => (await theme()).draft.code).toBeNull();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect(paper(page)).toContainText(/Kelpie Pay has \d/);
});

test("a built-in component is replaced, compared and used again", async ({ page }) => {
  test.skip(isMobile(page), "The preview is beside the code on a wider screen");
  await start({ components: { "risk-band": BAND } });
  await page.goto(`/settings/themes/${id}?component=risk-band`);
  await expect(paper(page)).toContainText("Still open: 5");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: /Replace a built-in one/ }).click();
  const dialog = page.getByRole("dialog", { name: "Replace a built-in one" });
  await expect(dialog.getByRole("button", { name: "Finding", exact: true })).toHaveCount(0);
  await dialog.getByRole("textbox").fill("severity sum");
  await dialog.getByRole("button", { name: "Severity summary" }).click();
  await expect(list(page).getByRole("button", { name: "Severity summary", exact: true }), "the keyboard goes on from the new one").toBeFocused();
  const template = page.getByRole("textbox", { name: "Template" });
  await expect(template).toBeVisible();
  await expect(page.getByRole("tab", { name: "Properties" })).toHaveCount(0);
  await rewrite(template, "<p>{{ report.findings.length }} altogether</p>");
  await expect(paper(page)).toContainText("5 altogether");
  await page.getByRole("complementary", { name: "Preview" }).getByText("Built in", { exact: true }).click();
  await expect(paper(page)).not.toContainText("altogether");
  await expect(paper(page)).toContainText("Critical");
  await page.getByRole("complementary", { name: "Preview" }).getByText("In this theme", { exact: true }).click();

  // A mistake keeps the last one that worked, and says where it is.
  await rewrite(template, "<p>{{ nowhere() }}</p>");
  await expect(page.getByText("This is the last version that worked.")).toBeVisible();
  await expect(paper(page)).toContainText("5 altogether");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await list(page).getByRole("button", { name: "Risk band", exact: true }).click();
  await expect(paper(page)).toContainText("Still open: 5");
  await page.getByRole("button", { name: "1 problem in the code" }).click();
  await expect(page.getByRole("list", { name: "Problems" })).toContainText("Line 1");
  await rewrite(template, "<p>Fine</p>");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();

  await list(page).getByRole("button", { name: "More options for Severity summary" }).click();
  await page.getByRole("menuitem", { name: "Use the built-in one" }).click();
  await page.getByRole("dialog", { name: "Use the built-in Severity summary again?" }).getByRole("button", { name: "Use the built-in one" }).click();
  await expect.poll(async () => Object.keys(await components())).toEqual(["risk-band"]);
});

test("another tag is followed by the theme's templates", async ({ page }) => {
  test.skip(isMobile(page), "The same dialog");
  await start({ templates: { header: '<div class="sk-page-header"><theme-risk-band /></div>' }, components: { "risk-band": BAND } });
  await page.goto(`/settings/themes/${id}?component=risk-band`);
  await page.getByRole("tab", { name: "Details" }).click();
  await page.getByLabel("Name", { exact: true }).fill("");
  await expect(page.getByLabel("Name", { exact: true })).toHaveAttribute("placeholder", "Risk band");
  await page.getByLabel("Name", { exact: true }).fill("Band of risk");
  await expect(list(page).getByRole("button", { name: "Band of risk", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Change tag" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tag").fill("theme-band");
  await expect(dialog).toContainText("Leave out theme-");
  await dialog.getByLabel("Tag").fill("header");
  await expect(dialog).toContainText("This tag is in use");
  await dialog.getByLabel("Tag").fill("band");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await theme()).draft.code).toMatchObject({ templates: { header: '<div class="sk-page-header"><theme-band /></div>' }, components: { band: { label: "Band of risk" } } });

  // What still prints it is said before it goes.
  await page.getByRole("button", { name: "More options for Band of risk" }).last().click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(page.getByRole("dialog", { name: "Remove Band of risk?" })).toContainText("header.vue print this component");
  await page.keyboard.press("Escape");
});

test("the code has the files of a theme's folder, and a mistake is on its line", async ({ page }) => {
  test.skip(isMobile(page), "The files are beside the code on a wider screen");
  await start({ templates: { cover: "<p>Cover</p>" }, components: { "risk-band": BAND } });
  await page.goto(`/settings/themes/${id}`);
  await mode(page, "Code");
  const files = page.getByRole("navigation", { name: "Theme files" });
  await expect(files.getByRole("button", { name: /\./ })).toHaveText(["cover.vue", "risk-band.vue", "risk-band.json", "styles.css", "settings.json"]);

  // One for Word starts as a copy.
  await files.getByRole("button", { name: "risk-band.vue" }).click();
  await files.getByRole("button", { name: "Add a template" }).click();
  await page.getByRole("menuitem", { name: /risk-band\.docx\.vue/ }).click();
  await expect(page.getByRole("textbox", { name: "components/risk-band.docx.vue" })).toContainText("report.findings.length");
  await expect.poll(async () => (await components())["risk-band"]?.docx).toBe(BAND.template);

  // The CSS is in the same file as the template.
  await files.getByRole("button", { name: "risk-band.vue" }).click();
  const vue = page.getByRole("textbox", { name: "components/risk-band.vue" });
  await expect(vue).toContainText("<style>");
  await rewrite(vue, "<b>{{ heading }}</b>\n<style>\nb { color: red; }\n</style>");
  await expect.poll(async () => (await components())["risk-band"]).toMatchObject({ template: "<b>{{ heading }}</b>", css: "b { color: red; }" });

  await files.getByRole("button", { name: "risk-band.json" }).click();
  const json = page.getByRole("textbox", { name: "components/risk-band.json" });
  await rewrite(json, '{\n  "label": "Band",\n  "properties": [\n    { "key": "heading", "label": "Heading", "kind": "words" }\n  ]\n}');
  const problems = page.getByRole("list", { name: "Problems" });
  await expect(problems).toContainText("components/risk-band.json:4");
  // In the form the same is wrong, and somebody who leaves hears about it.
  await mode(page, "Components");
  await page.getByRole("tab", { name: "Details" }).click();
  await expect(page.getByText("components/risk-band.json has a mistake in it")).toBeVisible();
  await page.getByRole("link", { name: "Themes", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /Leave without the latest changes to components\/risk-band.json/ })).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Open file" }).click();
  await expect(json).toBeVisible();

  // Step by step back, and to where it was.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(problems).toBeHidden();
  while (!(await vue.isVisible())) await page.keyboard.press("ControlOrMeta+z");
  await expect(vue).toContainText("<style>");
  expect((await components())["risk-band"]?.label).toBe("Risk band");
});

test("what somebody saved in another tab isn't written over", async ({ page, context }) => {
  test.skip(isMobile(page), "The same dialog");
  await start({ components: { "risk-band": BAND } });
  await page.goto(`/settings/themes/${id}?component=risk-band`);
  await expect(paper(page)).toContainText("Still open");
  const other = await context.newPage();
  await other.goto(`/settings/themes/${id}`);
  await other.locator("html[data-hydrated]").waitFor({ state: "attached" });
  const write = async (p: Page, text: string) => {
    await p.bringToFront();
    await mode(p, "Components");
    await rewrite(p.getByRole("textbox", { name: "Template" }), text);
  };
  await write(other, "<p>Theirs</p>");
  await expect.poll(async () => (await components())["risk-band"]?.template).toBe("<p>Theirs</p>");
  await write(page, "<p>Mine</p>");
  const asked = page.getByRole("dialog", { name: "This theme was changed somewhere else" });
  await asked.getByRole("button", { name: "Load the other draft" }).click();
  await expect(paper(page)).toHaveText("Theirs");
  // What was typed here is a step back.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(paper(page)).toHaveText("Mine");
  await expect.poll(async () => (await components())["risk-band"]?.template).toBe("<p>Mine</p>");

  await write(other, "<p>Other</p>");
  await other.getByRole("dialog").getByRole("button", { name: "Keep mine" }).click();
  await expect.poll(async () => (await components())["risk-band"]?.template).toBe("<p>Other</p>");
  await other.close();
});

test("a component is edited on a phone", async ({ page }) => {
  test.skip(!isMobile(page), "Phone only");
  await start({ components: { "risk-band": BAND, "severity-summary": { template: "<p>All</p>", css: "" } } });
  await page.goto(`/settings/themes/${id}`);
  await mode(page, "Components");
  await expectNoHorizontalOverflow(page);
  await list(page).getByRole("button", { name: "Risk band", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Template" })).toBeVisible();
  await expect(list(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Back to the components" })).toBeFocused();
  for (const tab of ["CSS", "Word", "Properties", "Details"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expectNoHorizontalOverflow(page);
  }
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(paper(page)).toContainText("Still open: 5");
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Back to the components" }).click();
  await expect(list(page).getByRole("button", { name: "Severity summary", exact: true })).toBeVisible();
});

test("everybody can use the components of a theme, and its files", async ({ page }) => {
  await start({ components: { band: BAND, "severity-summary": { template: "<ul><li v-for=\"s in component.figures\">{{ s.label }}: {{ s.count }}</li></ul>" } } });
  await page.goto(`/settings/themes/${id}?component=band`);
  await expect(page.getByRole("textbox", { name: "Template" })).toBeVisible();
  await expectUsable(page, "a component of a theme");
  await page.getByRole("tab", { name: "Properties" }).click();
  await expectUsable(page, "the properties of a component");
  await page.getByRole("tab", { name: "Details" }).click();
  await expectUsable(page, "the details of a component");
  await mode(page, "Code");
  await expectUsable(page, "the files of a theme");
  await mode(page, "Settings");
  await expectUsable(page, "the settings of a theme with components");
});
