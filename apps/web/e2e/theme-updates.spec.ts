import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { readTheme, writeTheme } from "@flawtrail/plugin-kit/theme";
import { CATALOG_URL, publish, type Listed } from "./catalog";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// A theme that comes with Flawtrail gets a new version: taken into the draft,
// looked at on the pages of a report, and published, while one report stays on
// the version it has.

test.skip(() => process.env.PLUGIN_CATALOG_URL !== CATALOG_URL, "The server has to read the list from e2e/catalog.ts (PLUGIN_CATALOG_URL).");

const onBoard = readFileSync(join(import.meta.dirname, "../../../plugins/dist/themes/nordic.json"), "utf8");
const HAVE = readTheme(onBoard).theme.version;
/** Version 9 of Nordic: wider side margins and another colour. */
function newer(over: object = {}): string {
  const { theme } = readTheme(onBoard);
  const { format: _, ...rest } = theme;
  return writeTheme({ ...rest, version: "9.0.0", tokens: { ...rest.tokens, colors: { primary: "#7a1f3d", link: "#7a1f3d" }, page: { margins: { left: 34, right: 34 } } }, ...over });
}

let admin: APIRequestContext;
const stamp = Date.now();
const made: { themes: string[]; engagements: string[] } = { themes: [], engagements: [] };
const list = async (...themes: Listed[]) => {
  publish(themes);
  expect((await admin.post("/api/themes/market/refresh")).ok()).toBe(true);
};
async function post<T = { id: string }>(url: string, data: object = {}): Promise<T> {
  const r = await admin.post(url, { data });
  expect(r.ok(), `${url}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}
const theme = async (name: string, preset = "nordic") => {
  const { id } = await post("/api/themes", { name: `E2E ${name} ${stamp}`, preset });
  made.themes.push(id);
  return id;
};
const report = async (title: string, themeId: string) => {
  const { id } = await post("/api/engagements", { title: `${title} ${stamp}`, type: "web_app", systemIds: [] });
  made.engagements.push(id);
  expect((await admin.patch(`/api/engagements/${id}`, { data: { themeId } })).ok()).toBe(true);
  return id;
};
const accent = async (engagement: string) => ((await (await admin.get(`/api/engagements/${engagement}/report`)).json()) as { tokens: { colors: { primary: string } } }).tokens.colors.primary;

test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
});
// A new theme starts from the newest there is, so every test starts with what came along.
test.beforeEach(() => list());
test.afterAll(async () => {
  // Also runs when all of it was skipped.
  if (!admin) return;
  for (const id of made.engagements) await admin.delete(`/api/engagements/${id}`);
  for (const id of made.themes) await admin.post(`/api/themes/${id}/archive`, { data: { archived: true } });
  await list();
  await admin.dispose();
});

test("a new version is seen on the pages before it is published, and one report stays as it is", async ({ page }) => {
  test.setTimeout(180_000);
  const id = await theme("Consultancy");
  const second = await theme("Second");
  const follows = await report("Follows", id);
  const stays = await report("Stays", id);
  const old = await accent(follows);
  await list({ text: newer(), trust: "official", notes: "More room beside the text." });

  // One report is nearly done, so it stays.
  await page.goto(`/engagements/${stays}/settings#theme`);
  await expect(page.getByText("Keep this version", { exact: true })).toBeInViewport();
  const keep = page.getByRole("checkbox", { name: "Keep this version" });
  const flip = () => page.getByText("Keep this version", { exact: true }).click();
  await expect(keep).not.toBeChecked();
  await flip();
  await expect(page.getByText(`The report stays on version 1 of E2E Consultancy ${stamp}, whatever is published later.`)).toBeVisible();
  await page.getByRole("button", { name: "Save details" }).click();
  await expect.poll(async () => ((await (await admin.get(`/api/engagements/${stays}`)).json()) as { keeps: unknown }).keeps).toMatchObject({ version: 1 });

  // All new versions in one place, and only the ones that are ticked are taken.
  await page.goto("/settings/themes");
  await page.getByRole("button", { name: "See what's new" }).click();
  const updates = page.getByRole("dialog", { name: "New versions of your themes" });
  const row = updates.getByRole("listitem").filter({ hasText: `E2E Consultancy ${stamp}` });
  await expect(row).toContainText(`Version 9.0.0. You have ${HAVE}.`);
  await expect(row).toContainText("More room beside the text.");
  for (const other of await updates.getByRole("listitem").all()) {
    if (!(await other.innerText()).includes("E2E Consultancy")) await other.locator("label").click();
  }
  await expectNoHorizontalOverflow(page);
  await updates.getByRole("button", { name: "Put it in the draft" }).click();
  await row.getByRole("link", { name: "See what changes" }).click();
  await page.waitForURL(`**/settings/themes/${id}?compare=1`);

  // Before and after, on the report that will change.
  const compare = page.getByRole("region", { name: "What changes on the pages" });
  await expect(compare.getByRole("combobox", { name: "Report to compare" })).toContainText(`Follows ${stamp}`);
  await expect(compare.getByText(/^\d+ of \d+ pages? looks? different/)).toBeVisible({ timeout: 60_000 });
  await expect(compare.getByText("Looks different").first()).toBeVisible();
  const pages = compare.locator(".sk-page:visible");
  await expect(pages.first()).toBeVisible();
  if (isMobile(page)) {
    const before = await pages.first().screenshot();
    await compare.getByText("Now", { exact: true }).click();
    expect((await pages.first().screenshot()).equals(before)).toBe(false);
  } else {
    const [a, b] = [await pages.nth(0).boundingBox(), await compare.locator(".sk-paged").nth(1).locator(".sk-page:visible").first().boundingBox()];
    expect(a!.y).toBe(b!.y);
    expect(b!.x).toBeGreaterThan(a!.x + a!.width);
  }
  await expectNoHorizontalOverflow(page);
  expect(await accent(follows)).toBe(old);

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish version 2?" });
  await expect(dialog.getByRole("heading", { name: "1 report being worked on will look like version 2" })).toBeVisible();
  const gets = dialog.getByRole("checkbox", { name: `Follows ${stamp}` });
  await expect(gets).toBeChecked();
  await expect(dialog.getByRole("heading", { name: "1 stays on the version it has already" })).toBeVisible();
  // Unticked, it would stay as well.
  await dialog.getByText(`Follows ${stamp}`).click();
  await expect(dialog.getByRole("heading", { name: "No report being worked on will change" })).toBeVisible();
  await dialog.getByText(`Follows ${stamp}`).click();
  await expect(gets).toBeChecked();
  await expect(dialog.getByRole("listitem").filter({ hasText: `Stays ${stamp}` })).toContainText("version 1");
  await expect(dialog.getByLabel("What changed")).toHaveValue("Nordic 9.0.0");
  await dialog.getByRole("button", { name: "Publish version 2" }).click();
  await expect(page.getByText("Published version 2")).toBeVisible();
  expect(await accent(follows)).toBe("#7a1f3d");
  expect(await accent(stays)).toBe(old);
  // The other theme wasn't ticked, so nothing happened to it.
  expect(await (await admin.get(`/api/themes/${second}`)).json()).toMatchObject({ unpublished: false, origin: { version: HAVE }, update: { version: "9.0.0" } });

  // The one that stayed says so, and can come along later.
  await page.goto(`/engagements/${stays}/settings`);
  await expect(page.getByText(`The report stays on version 1 of E2E Consultancy ${stamp}. The newest is version 2: turn this off to get it.`)).toBeVisible();
  await flip();
  await page.getByRole("button", { name: "Save details" }).click();
  await expect.poll(() => accent(stays)).toBe("#7a1f3d");
});

test("changes made here are compared too, and a report where nothing changes says so", async ({ page }) => {
  test.setTimeout(120_000);
  const id = await theme("Own", "flawtrail");
  const { draft } = (await (await admin.get(`/api/themes/${id}`)).json()) as { draft: { labels: object[]; colors: object } };
  await admin.patch(`/api/themes/${id}`, { data: { draft: { ...draft, labels: [...draft.labels, { key: "e2e", name: "On no page", color: "#111111" }] } } });
  await page.goto(`/settings/themes/${id}`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "See what changes" }).click();
  const compare = page.getByRole("region", { name: "What changes on the pages" });
  await expect(compare.getByText("This report looks the same in both versions.")).toBeVisible({ timeout: 60_000 });

  await admin.patch(`/api/themes/${id}`, { data: { draft: { ...draft, colors: { ...draft.colors, heading: "#aa0000" } } } });
  await page.reload();
  await expect(compare.getByText(/^\d+ of \d+ pages? looks? different/)).toBeVisible({ timeout: 60_000 });
  // Each page has its own gradients, not those of the same page in the other version.
  const elsewhere = await compare.evaluate((el) =>
    [...el.querySelectorAll('.sk-paged [fill^="url("]')].map((x) => ({ page: x.closest(".sk-page"), id: /#([^")]+)/.exec(x.getAttribute("fill")!)![1]! })).filter((x) => document.getElementById(x.id)?.closest(".sk-page") !== x.page).length,
  );
  expect(elsewhere).toBe(0);
  expect(await compare.locator('.sk-paged [fill^="url("]').count()).toBeGreaterThan(0);
  await compare.getByRole("button", { name: "Back to the designer" }).click();
  await expect(compare).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/settings/themes/${id}$`));
});

test("a version that needs a newer Flawtrail is named, not offered", async ({ page }) => {
  const id = await theme("Later");
  await list({ text: newer({ minFlawtrail: "99.0.0" }), trust: "official", notes: "Needs more." });
  await page.goto(`/settings/themes/${id}`);
  await expect(page.getByText(`Flawtrail made version 9.0.0, which needs Flawtrail 99.0.0 or newer. You have ${HAVE}.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "See what's new" })).toBeHidden();
  const data = { sha256: readTheme(newer({ minFlawtrail: "99.0.0" })).hash };
  expect((await admin.post(`/api/themes/${id}/update`, { data })).status()).toBe(404);
  const look = await admin.get(`/api/themes/market/${data.sha256}`);
  expect([look.status(), ((await look.json()) as { statusMessage: string }).statusMessage]).toEqual([409, expect.stringContaining("Flawtrail 99.0.0")]);
  // The one on board is still what a new theme starts from.
  expect(((await (await admin.get("/api/themes/market")).json()) as { themes: { id: string; version: string }[] }).themes.find((t) => t.id === "nordic")?.version).toBe(HAVE);
});
