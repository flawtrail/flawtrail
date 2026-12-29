import { randomBytes } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { contains, db, there } from "@flawtrail/db";
import { rpc, use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// An agent gets a key that makes and edits report themes, and changes one. The
// person sees who changed it in the list and in the designer, looks at what is
// different on the pages, undoes it or publishes it. Who is refused, and what
// can't be sent, is in test/agent-themes.test.ts.

const mark = randomBytes(3).toString("hex");
const NAME = `Theme builder ${mark}`;
const THEME = `Kelpie Pay ${mark}`;
let admin: APIRequestContext;
let agent: APIRequestContext | undefined;
let themeId: string;

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  admin = await apiAs(playwright, baseURL!, "admin");
  themeId = ((await (await admin.post("/api/themes", { data: { name: THEME, preset: "nordic" } })).json()) as { id: string }).id;
});
test.afterEach(async () => {
  await agent?.dispose();
  agent = undefined;
  await admin.dispose();
  // The versions and the theme point at each other.
  await db.Theme.where((t) => contains(t.name, mark)).updateAndCount({ latestVersionId: null });
  await db.ThemeVersion.where((v) => v.theme.some((t) => contains(t.name, mark))).deleteAndCount();
  await db.Theme.where((t) => contains(t.name, mark)).deleteAndCount();
  const { id } = (await db.User.where({ name: NAME }).select("id").first()) ?? {};
  if (!id) return;
  await db.ActivityEvent.where({ actorId: id }).deleteAndCount();
  await db.User.where({ id }).deleteAndCount();
});

test("an agent with the permission changes a theme, and a person undoes or publishes it", async ({ page, playwright, baseURL }) => {
  test.slow();
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "New agent" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New agent" });
  await dialog.getByLabel("Name", { exact: true }).fill(NAME);
  const themes = dialog.getByRole("checkbox", { name: "Make and edit report themes" });
  await expect(themes).not.toBeChecked();
  for (const other of ["Submit findings", "Write to the activity log", "Import scans"]) await dialog.getByText(other, { exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Create agent" })).toBeDisabled();
  // Themes belong to no engagement, so none has to be chosen.
  await dialog.getByText("Make and edit report themes", { exact: true }).click();
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "Create agent" }).click();
  const done = page.getByRole("dialog", { name: "Copy your API key" });
  await expect(done).toContainText(`${NAME} can read and make and edit report themes.`);
  const secret = (await done.locator("code").first().innerText()).trim();
  await done.getByRole("button", { name: "Done" }).click();

  agent = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } });
  const tools = (await rpc<{ tools: { name: string }[] }>(agent, "tools/list")).tools.map((t) => t.name);
  expect(tools).toEqual(expect.arrayContaining(["list_themes", "read_theme", "write_theme", "check_theme"]));
  expect(tools).not.toContain("submit_finding");
  const write = async (heading: string) => {
    const read = (await use(agent!, "read_theme", { themeId })).value as { revision: string };
    const wrote = await use(agent!, "write_theme", { themeId, revision: read.revision, values: { "colors.heading": heading } });
    expect(wrote.error).toBeUndefined();
    expect(wrote.value).toMatchObject({ works: true, changed: ["theme.json"] });
  };
  const draftOf = async () => (await (await admin.get(`/api/themes/${themeId}`)).json()) as { draft: { colors: { heading: string } }; version: { number: number }; unpublished: boolean };
  const was = (await draftOf()).draft.colors.heading;
  await write("#7a1f5c");

  await page.goto("/settings/themes");
  const row = page.getByRole("listitem").filter({ hasText: THEME });
  await expect(row.getByText(`Changed by ${NAME}`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await row.getByRole("link").click();
  const note = page.getByRole("status").filter({ hasText: `Changed by ${NAME}` });
  await expect(note).toBeVisible();
  await expect(note).toContainText("Reports use it once you publish.");
  await expectNoHorizontalOverflow(page);
  await note.getByRole("button", { name: "View changes" }).click();
  const compare = page.getByRole("region", { name: "What changes on the pages" });
  await expect(compare.getByText(/pages? looks? different/)).toBeVisible({ timeout: 30_000 });
  await expect(note.getByRole("button", { name: "View changes" })).toHaveCount(0);
  await note.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("The agent's changes were undone")).toBeVisible();
  await expect(note).toHaveCount(0);
  expect(await draftOf()).toMatchObject({ unpublished: false, draft: { colors: { heading: was } } });

  await write("#1c6b4a");
  await page.reload();
  await expect(note).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Publish version 2" }).click();
  await expect(page.getByText("Published version 2")).toBeVisible();
  await expect(note).toHaveCount(0);
  expect(await draftOf()).toMatchObject({ unpublished: false, version: { number: 2 }, draft: { colors: { heading: "#1c6b4a" } } });
});

test("somebody who works on the theme meanwhile is asked before anything of either is lost", async ({ page, playwright, baseURL }) => {
  test.skip(test.info().project.name === "mobile", "The same dialog, beside controls that need a wide screen.");
  const recon = there(await db.User.where({ name: "Recon agent" }).select("id").first());
  const { secret, id: tokenId } = (await (await admin.post(`/api/agents/${recon.id}/tokens`, { data: { name: `themes ${mark}`, rights: ["themes"], all: false, engagementIds: [], expiresInDays: 1 } })).json()) as { secret: string; id: string };
  agent = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } });
  try {
    await page.goto(`/settings/themes/${themeId}`);
    const { revision } = (await use(agent, "read_theme", { themeId })).value as { revision: string };
    expect((await use(agent, "write_theme", { themeId, revision, values: { "colors.primary": "#7a1f5c" } })).error).toBeUndefined();
    await page.getByRole("button", { name: "Colours", exact: true }).click();
    const primary = page.getByRole("textbox", { name: /Primary/ }).first();
    await primary.fill("#123456");
    await primary.press("Enter");
    const asked = page.getByRole("dialog").filter({ hasText: /changed/i });
    await expect(asked).toBeVisible();
    // The agent sends the revision it knows, and gets what the person made of it.
    await asked.getByRole("button").first().click();
    await expect(asked).toHaveCount(0);
    await expect(page.getByText("Unpublished changes").first()).toBeVisible();
    const late = await use(agent, "write_theme", { themeId, revision, values: { "colors.accent": "#445566" } });
    expect(late.error).toContain("#123456");
  } finally {
    await db.ApiToken.where({ id: tokenId }).deleteAndCount();
  }
});
