import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { apiAs } from "./helpers";

// The themes that come with Flawtrail: an update of the app brings new ones
// along, and they are added with one press. Whatever is done with a theme
// shows at once in every menu that lists them.

type Row = { id: string; name: string };
type Offer = { id: string; name: string; sha256: string; installed: Row[]; archived: Row[] };
let admin: APIRequestContext;
const themes = async () => (await (await admin.get("/api/themes")).json()) as Row[];
const offer = async (id: string) => ((await (await admin.get("/api/themes/market")).json()) as { themes: Offer[] }).themes.find((t) => t.id === id)!;
const archive = async (id: string, archived: boolean) => expect((await admin.post(`/api/themes/${id}/archive`, { data: { archived } })).ok()).toBe(true);
/** Themes can't be deleted, so the page is told that these were never here. Only for pages reached by a link. */
const neverAdded = (page: Page, ...ids: string[]) =>
  page.route("**/api/themes/market", async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as { themes: Offer[] };
    for (const t of json.themes) Object.assign(t, ids.includes(t.id) ? { installed: [], archived: [] } : { installed: [{ id: "x", name: t.name }] });
    await route.fulfill({ response, json });
  });

/** Null for a test that is skipped: what comes after a test is done then too. */
let before: string[] | null = null;
test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
});
test.beforeEach(async ({}, info) => {
  test.skip(info.project.name === "mobile", "The menu of the app is behind a button there.");
  before = (await themes()).map((t) => t.id);
});
test.afterEach(async () => {
  for (const t of before ? await themes() : []) if (!before!.includes(t.id)) await archive(t.id, true);
});
test.afterAll(async () => admin?.dispose());

const toThemes = async (page: Page) => {
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("link", { name: "Report themes" }).click();
  await expect(page.getByRole("heading", { name: "Report themes", level: 1 })).toBeVisible();
};
/** The themes to choose from beside a component's preview. The page isn't loaded again on the way there. */
async function inThePreview(page: Page) {
  if (!page.url().endsWith("/library/components")) await page.getByRole("link", { name: "Components", exact: true }).click();
  await page.waitForURL("**/library/components");
  await page.locator('main a[href^="/library/components/"]').first().click();
  await page.getByRole("combobox", { name: "Theme" }).click();
  await expect(page.getByRole("option").first()).toBeVisible();
  const names = (await page.getByRole("option").allTextContents()).map((n) => n.trim());
  await page.keyboard.press("Escape");
  // The designer has the window to itself.
  await page.getByRole("link", { name: "Components", exact: true }).click();
  await page.waitForURL("**/library/components");
  return names;
}
const cardOf = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("button", { name, exact: true }) });

test("a theme is added from its card, and the menus have it at once", async ({ page }) => {
  const { installed: [here] } = await offer("monogram");
  if (here) await archive(here.id, true);
  try {
    await page.goto("/library/components");
    expect(await inThePreview(page)).not.toContain("Monogram");

    await neverAdded(page, "monogram");
    await toThemes(page);
    await page.getByRole("tab", { name: "Browse" }).click();
    const card = cardOf(page, "Monogram");
    const add = card.getByRole("button", { name: "Add Monogram" });
    await expect(add).toBeVisible();
    await page.unroute("**/api/themes/market");
    await add.click();
    await expect(page.getByText("Monogram is ready to use")).toBeVisible();
    // The next one can be added right away.
    await expect(page).toHaveURL(/tab=browse/);
    await expect(card.getByRole("link", { name: "Added" })).toBeVisible();

    expect(await inThePreview(page)).toContain("Monogram");
  } finally {
    if (here) await archive(here.id, false);
  }
});

test("an archived theme is restored from its card", async ({ page }) => {
  const { installed: [here] } = await offer("mosaic");
  await archive(here!.id, true);
  try {
    await page.goto("/settings/themes?tab=browse");
    const card = cardOf(page, "Mosaic");
    await expect(card.getByRole("button", { name: "Add Mosaic" })).toHaveCount(0);
    await card.getByRole("button", { name: "Restore Mosaic" }).click();
    await expect(card.getByRole("link", { name: "Added" })).toBeVisible();
  } finally {
    await archive(here!.id, false);
  }
});

test("themes that came with an update are named, and added together", async ({ page }) => {
  const added: string[] = [];
  await page.route("**/api/themes/market/install", async (route) => {
    added.push((route.request().postDataJSON() as { sha256: string }).sha256);
    await route.fulfill({ json: { id: "x", name: added.length === 1 ? "Stripes" : "Mosaic", todo: [], components: [] } });
  });
  await page.goto("/library/components");
  await neverAdded(page, "stripes", "mosaic");
  await toThemes(page);
  await expect(page.getByText(/^Stripes and Mosaic come with \w+ and aren't added yet\.$/)).toBeVisible();
  await page.unroute("**/api/themes/market");
  await page.getByRole("button", { name: "Add all 2" }).click();
  await expect(page.getByText("Added Stripes and Mosaic")).toBeVisible();
  expect(added).toEqual([(await offer("stripes")).sha256, (await offer("mosaic")).sha256]);
  await expect(page.getByText("aren't added yet")).toBeHidden();
});
