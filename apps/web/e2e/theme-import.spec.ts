import type { APIRequestContext, Page } from "@playwright/test";
import type { ThemeTokens } from "@flawtrail/core";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// A theme that somebody makes in a folder and brings back as a file, again and again.
// Themes can't be deleted, so the ones from here are archived afterwards.

type Theme = { id: string; name: string; draft: ThemeTokens; version: { number: number } | null };
let admin: APIRequestContext;
/** One for each size of screen: they run at the same time. */
let NAME = "";
const all = async (archived = "") => (await (await admin.get(`/api/themes${archived}`)).json()) as Theme[];
const ours = async () => (await all()).filter((t) => t.name.startsWith(NAME));
const theme = async (id: string) => (await (await admin.get(`/api/themes/${id}`)).json()) as Theme;
const archive = async () => {
  for (const t of await ours()) await admin.post(`/api/themes/${t.id}/archive`, { data: { archived: true } });
};
test.beforeAll(async ({ playwright, baseURL }, { project }) => {
  NAME = `E2E harbour night ${project.name}`;
  admin = await apiAs(playwright, baseURL!, "admin");
  await archive();
});
test.afterAll(async () => {
  await archive();
  await admin.dispose();
});

/** As flawtrail-theme pack writes it. */
const file = (version: string, titleSize: unknown) => ({
  format: "report-theme/1", id: NAME.toLowerCase().replaceAll(" ", "-"), name: NAME, version, description: "A dark cover.", publisher: "Mossgate", license: "MIT", demo: [], components: [], assets: [],
  tokens: { cover: { titleSize } },
});
/** The theme is here, once, from the first version of its file. */
async function start() {
  await archive();
  const added = await admin.post("/api/themes/import", { data: file("1.0.0", 30) });
  expect(added.ok(), await added.text()).toBe(true);
}
async function choose(page: Page, name: string, what: object | string) {
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import", exact: true }).click()]);
  await picker.setFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof what === "string" ? what : JSON.stringify(what)) });
}

test("the file of a theme that is here updates its draft in two presses", async ({ page }) => {
  await archive();
  await page.goto("/settings/themes");
  await choose(page, "harbour.report-theme.json", file("1.0.0", 30));
  await expect(page.getByText(`Imported ${NAME}`)).toBeVisible();
  const [{ id }] = (await ours()) as [Theme];

  await choose(page, "harbour.report-theme.json", file("1.1.0", 44));
  const dialog = page.getByRole("dialog", { name: `Import ${NAME}` });
  await expect(dialog).toContainText("Version 1.1.0 by Mossgate");
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: `Update ${NAME}` }).click();
  // Straight to what is different, and only that. Publishing is a press of its own.
  await expect(page).toHaveURL(new RegExp(`/settings/themes/${id}\\?compare=1`));
  await expect(page.getByRole("region", { name: "What changes on the pages" }).getByRole("status").first()).toHaveText(/^1 of \d+ pages looks different$/);
  expect(await theme(id)).toMatchObject({ version: { number: 1 }, draft: { cover: { titleSize: 44 } } });
  await page.getByRole("button", { name: "Undo update" }).click();
  await expect.poll(async () => (await theme(id)).draft.cover.titleSize).toBe(30);
});

test("a file with nothing new says so, and another copy is a choice", async ({ page }) => {
  await start();
  await page.goto("/settings/themes");
  await choose(page, "harbour.report-theme.json", file("1.0.0", 30));
  const dialog = page.getByRole("dialog", { name: `Import ${NAME}` });
  await dialog.getByRole("button", { name: `Update ${NAME}` }).click();
  await expect(page.getByText("There is nothing new in this file")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/themes$/);

  await choose(page, "harbour.report-theme.json", file("1.0.0", 30));
  // Closing it leaves everything as it was, and gives the keyboard back.
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeFocused();
  expect(await ours()).toHaveLength(1);

  await choose(page, "harbour.report-theme.json", file("1.0.0", 30));
  await dialog.getByRole("button", { name: "Add as a new theme" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await ours()).length).toBe(2);
  // Now somebody has to say which.
  await choose(page, "harbour.report-theme.json", file("1.2.0", 46));
  await expect(dialog.getByText("Theme to update")).toBeVisible();
});

test("a file that isn't a theme is refused where it was chosen", async ({ page }) => {
  await page.goto("/settings/themes");
  await choose(page, "notes.json", "not even JSON");
  await expect(page.getByText("That file isn't a theme.")).toBeVisible();
  await choose(page, "harbour.report-theme.json", { ...file("1.3.0", 46), id: "Not An Id", name: "Something else" });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/themes$/);
});
