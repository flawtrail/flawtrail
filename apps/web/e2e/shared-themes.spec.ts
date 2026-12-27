import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { STANDARD_THEME_CODE } from "@flawtrail/core";
import { readTheme, writeTheme, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { CATALOG_URL, FOLDER, publish, type Listed } from "./catalog";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// Report themes from other organisations: seen on real pages, added with this
// organisation in them, updated without losing what was changed here; and
// ours, shared without giving away whose they are.

test.skip(() => !process.env.PLUGIN_CATALOG_URL || process.env.PLUGIN_CATALOG_URL !== CATALOG_URL, "The server has to read the list from e2e/catalog.ts (PLUGIN_CATALOG_URL).");

const PICTURE = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20" viewBox="0 0 80 20"><path fill="#7a3b1d" d="M0 0h80v20H0z"/></svg>').toString("base64");
const FONT = readFileSync(join(import.meta.dirname, "../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2")).toString("base64");
/** A theme written as code, with a font, a logo and a component of its own. */
function harbour(version: string, over: { accent?: string; css?: string } = {}): string {
  const footer = `<div class="foot"><e2e-stamp text="Checked"></e2e-stamp><span>{{ s.contact }}</span></div>`;
  const file: Omit<SharedTheme, "format"> = {
    id: "harbour", name: "E2E Harbour", version, description: "Warm, with a serif made for headlines.", publisher: "Fjord Studio", license: "MIT",
    demo: ["identity.companyName", "identity.logo", "settings.contact"],
    tokens: {
      identity: { companyName: "Fjellvakt Security", logo: { assetId: "logo" } },
      colors: { primary: "#7a3b1d", accent: over.accent ?? "#c98a3a", heading: "#3a2418" },
      fonts: { heading: "Harbour Display", custom: [{ family: "Harbour Display", assetId: "display", weight: "100 900" }] },
      settings: { contact: "security@example.com" },
      code: {
        ...STANDARD_THEME_CODE,
        templates: { ...STANDARD_THEME_CODE.templates, footer },
        styles: `${STANDARD_THEME_CODE.styles}\n.foot { display: flex; justify-content: space-between; font-size: 8pt; ${over.css ?? ""} }`,
        settings: { groups: [{ title: "Contact", fields: [{ key: "contact", label: "Contact address", type: "text", default: "" }] }] },
      },
    },
    components: [{ name: "e2e-stamp", label: "Stamp", description: "", icon: "stamp", inline: true, template: `<b class="stamp">{{ text }}</b>`, css: ".stamp { color: #7a3b1d; }", args: [{ key: "text", label: "Text", kind: "text", default: "" }], enabled: true }],
    assets: [{ id: "logo", name: "logo", data: PICTURE }, { id: "display", name: "Harbour Display", license: "OFL-1.1", data: FONT }],
  };
  return writeTheme(file);
}

let admin: APIRequestContext;
const list = async (...themes: Listed[]) => {
  publish(themes);
  expect((await admin.post("/api/themes/market/refresh")).ok()).toBe(true);
  expect(await (await admin.get("/api/themes/market")).json()).toMatchObject({ on: true, error: "" });
};
type Row = { id: string; name: string };
const rows = async () => (await (await admin.get("/api/themes")).json()) as Row[];
/** Themes can only be archived. Those of an earlier run would count as installed. */
async function putAway() {
  for (const t of await rows()) if (/^E2E (Harbour|share)/.test(t.name)) await admin.post(`/api/themes/${t.id}/archive`, { data: { archived: true } });
}
test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
});
test.beforeEach(putAway);
test.afterAll(async () => {
  // Also runs when all of it was skipped.
  if (!admin) return;
  await putAway();
  await list();
  for (const c of (await (await admin.get("/api/components")).json()) as { id: string; name: string }[]) if (c.name.startsWith("e2e-stamp")) await admin.delete(`/api/components/${c.id}`);
  await admin.dispose();
});

test("a theme is seen on real pages, then added with this organisation in it", async ({ page }) => {
  await list({ text: harbour("1.0.0"), notes: "The first one." });
  await page.goto("/settings/themes?tab=browse");
  const card = page.getByRole("listitem").filter({ hasText: "E2E Harbour" });
  await expect(card).toContainText("Fjord Studio");
  await expect(card).toContainText("Reviewed");
  await expect(card.locator(".sk-paged .sk-page").first()).toBeVisible();
  await expect(card.locator(".sk-page:visible")).toHaveCount(2);
  await expectNoHorizontalOverflow(page);

  await card.getByRole("button", { name: "E2E Harbour" }).click();
  const dialog = page.getByRole("dialog", { name: "E2E Harbour" });
  await expect(dialog.getByRole("button", { name: "Add to your themes" })).toBeInViewport();
  await expect(dialog.locator(".sk-paged .sk-page").nth(3)).toBeAttached();
  await expect(dialog.locator(".sk-page .stamp").first()).toHaveText("Checked");
  await expect(dialog).toContainText("security@example.com");
  await expect(dialog).toContainText("Harbour Display, OFL-1.1");
  expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.includes("Harbour Display") && f.status === "loaded"))).toBe(true);
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "Add to your themes" }).click();

  await page.waitForURL(/\/settings\/themes\/c/);
  await expect(page.getByText("Left for you to fill in: Logo and Contact address.")).toBeVisible();
  const { draft, version } = await (await admin.get(`/api/themes/${page.url().split("/").at(-1)}`)).json();
  const org = await (await admin.get("/api/settings")).json();
  expect(draft.identity).toMatchObject({ companyName: org.orgName, logo: null });
  expect(JSON.stringify({ ...draft, code: null })).not.toMatch(/fjellvakt|example\.com/i);
  expect(version.number).toBe(1);

  // Filled in, or left empty on purpose: then it stops asking.
  await page.getByRole("button", { name: "Leave as is" }).click();
  await expect(page.getByText("Left for you to fill in")).toBeHidden();
  await page.goto("/settings/themes?tab=browse");
  await expect(page.getByRole("listitem").filter({ hasText: "E2E Harbour" })).toContainText("You have this");
});

test("a new version keeps what was changed here, and can be undone", async ({ page }) => {
  const first = harbour("1.0.0");
  await list({ text: first });
  const { theme } = readTheme(first);
  const added = await (await admin.post("/api/themes/market/install", { data: { sha256: readTheme(first).hash } })).json();
  const read = async () => (await (await admin.get(`/api/themes/${added.id}`)).json()) as { draft: { colors: Record<string, string>; settings: object; code: { styles: string } }; published: { colors: Record<string, string> }; unpublished: boolean; undoable: boolean; todo: string[] };
  const { draft, todo } = await read();
  expect(todo).toContain("Logo");
  await admin.patch(`/api/themes/${added.id}`, { data: { draft: { ...draft, colors: { ...draft.colors, accent: "#123456" }, settings: { contact: "us@nordlys.example" } } } });
  await admin.post(`/api/themes/${added.id}/publish`, { data: { note: "Ours" } });

  await list({ text: harbour("1.1.0", { accent: "#ff0000", css: "letter-spacing: 1px;" }), notes: "More room in the footer." }, { text: first });
  await page.goto("/settings/themes");
  await page.getByRole("button", { name: `Get version 1.1.0 of ${added.name}` }).click();
  const dialog = page.getByRole("dialog", { name: "Version 1.1.0 of" });
  await expect(dialog).toContainText("More room in the footer.");
  await expect(dialog).toContainText("Accent and Contact address");
  await dialog.getByRole("button", { name: "Put it in the draft" }).click();
  // What changes on the pages is there at once.
  await page.waitForURL(`**/settings/themes/${added.id}?compare=1`);
  await expect(page.getByRole("region", { name: "What changes on the pages" })).toBeVisible();
  await expect(page.getByText(`The draft has version 1.1.0 of ${theme.name}.`)).toBeVisible();
  let now = await read();
  expect(now.draft.colors.accent).toBe("#123456");
  expect(now.draft.settings).toEqual({ contact: "us@nordlys.example" });
  expect(now.draft.code.styles).toContain("letter-spacing");
  // What was left as it is isn't asked for again.
  expect(now.todo).toEqual([]);
  // Nothing reports use has changed.
  expect(now.published.colors.accent).toBe("#123456");
  expect(now.unpublished).toBe(true);

  await page.getByRole("button", { name: "Undo the update" }).click();
  await expect(page.getByText("Fjord Studio made version 1.1.0. You have 1.0.0.")).toBeVisible();
  expect((await read()).draft.code.styles).not.toContain("letter-spacing");

  await page.getByRole("button", { name: "See what's new" }).click();
  await page.getByRole("button", { name: "Put it in the draft" }).click();
  await expect(page.getByText("Both of you changed Accent, and yours stayed.")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish version 3" }).click();
  await expect(page.getByText("The draft has version 1.1.0")).toBeHidden();
  now = await read();
  expect(now).toMatchObject({ unpublished: false, undoable: false });
});

test("a withdrawn version says so where it is used, and isn't offered", async ({ page }) => {
  const file = harbour("1.0.0");
  await list({ text: file });
  const added = await (await admin.post("/api/themes/market/install", { data: { sha256: readTheme(file).hash } })).json();
  await list({ text: file, withdrawn: "Its font may not be passed on." });
  await page.goto("/settings/themes?tab=browse");
  await expect(page.getByRole("heading", { name: "Nordic" })).toBeVisible();
  await expect(page.getByText("E2E Harbour")).toBeHidden();
  expect((await admin.post("/api/themes/market/install", { data: { sha256: readTheme(file).hash } })).status()).toBe(409);
  await page.goto(`/settings/themes/${added.id}`);
  await expect(page.getByText("Version 1.0.0 was withdrawn: Its font may not be passed on.")).toBeVisible();
});

test("a component that is here already is never changed by a theme", async () => {
  const install = async (text: string) => {
    await list({ text });
    const r = await admin.post("/api/themes/market/install", { data: { sha256: readTheme(text).hash } });
    expect(r.ok(), await r.text()).toBe(true);
    return (await r.json()) as { id: string; components: string[] };
  };
  const file = harbour("1.0.0");
  await install(file);
  // The same again is used as it is.
  expect((await install(file)).components).toEqual([]);
  const other = await install(file.replace("#7a3b1d; }", "#00ff00; }").replace('"version": "1.0.0"', '"version": "9.0.0"'));
  expect(other.components).toHaveLength(1);
  expect(other.components[0]).toMatch(/^e2e-stamp-\d$/);
  const { draft } = await (await admin.get(`/api/themes/${other.id}`)).json();
  expect(draft.code.templates.footer).toContain(`<${other.components[0]} `);
});

test("our own theme is shared without our name in it", async ({ page }) => {
  const made = await (await admin.post("/api/themes", { data: { name: "E2E share me", preset: "corporate", description: "Blue and plain." } })).json();
  const { draft } = await (await admin.get(`/api/themes/${made.id}`)).json();
  const upload = await admin.post("/api/assets", { multipart: { kind: "logo", file: { name: "nordlys-logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(PICTURE, "base64") } } });
  const logo = { assetId: ((await upload.json()) as { id: string }).id };
  const patched = await admin.patch(`/api/themes/${made.id}`, {
    data: { draft: { ...draft, identity: { ...draft.identity, companyName: "Nordlys Energi", logo }, footer: { ...draft.footer, left: "Nordlys Energi, +47 22 33 44 55" }, code: { ...STANDARD_THEME_CODE, styles: `${STANDARD_THEME_CODE.styles}\n/* Made for Nordlys */` } } },
  });
  expect(patched.ok(), await patched.text()).toBe(true);

  await page.goto("/settings/themes");
  await page.getByRole("listitem").filter({ hasText: "E2E share me" }).getByRole("button", { name: "Theme actions" }).click();
  await page.getByRole("menuitem", { name: "Share this theme" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Made by").fill("A friend");
  await dialog.getByRole("button", { name: "Make the file" }).click();
  await expect(dialog.locator(".sk-paged .sk-page").first()).toBeVisible();
  await expect(dialog).toContainText("{company}, +47 00 00 00 00");
  await expectNoHorizontalOverflow(page);

  // What is written in the code is for a person to decide.
  await expect(dialog.getByText(/^styles\.css, line \d+$/)).toBeVisible();
  const save = dialog.getByRole("button", { name: "Save the file" });
  await expect(save).toBeDisabled();
  await dialog.getByText("Everyone may see these").click();
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  expect(download.suggestedFilename()).toBe("e2e-share-me-1.0.0.report-theme.json");
  await expect(dialog.getByRole("heading", { name: "Hand it in" })).toBeVisible();

  const text = readFileSync(await download.path(), "utf8");
  const { theme } = readTheme(text);
  expect(JSON.stringify({ ...theme, tokens: { ...theme.tokens, code: null } })).not.toMatch(/nordlys|22 33 44/i);
  expect(theme.publisher).toBe("A friend");

  // Opened somewhere, it has that organisation's name.
  const back = await admin.post("/api/themes/import", { data: text, headers: { "content-type": "application/json" } });
  expect(back.ok(), await back.text()).toBe(true);
  const again = await (await admin.get(`/api/themes/${((await back.json()) as Row).id}`)).json();
  const org = await (await admin.get("/api/settings")).json();
  expect(again.draft.identity.companyName).toBe(org.orgName);
  expect(again.draft.footer.left).toBe("");
});

test("a theme named after us needs another name to be shared", async ({ page }) => {
  const { orgName } = await (await admin.get("/api/settings")).json();
  const { id } = (await (await admin.post("/api/themes", { data: { name: `${orgName} reports`, preset: "corporate", description: `For ${orgName}.` } })).json()) as Row;
  try {
    await page.goto(`/settings/themes/${id}`);
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Share this theme" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("named after your company");
    for (const field of ["Name", "Short id", "What it is like"]) await expect(dialog.getByLabel(field)).toHaveValue("");
  } finally {
    await admin.post(`/api/themes/${id}/archive`, { data: { archived: true } });
  }
});

test("someone else's theme is shared under an id of its own", async () => {
  await list({ text: harbour("1.0.0") });
  const { id } = (await (await admin.post("/api/themes/market/install", { data: { sha256: readTheme(harbour("1.0.0")).hash } })).json()) as Row;
  const form = await (await admin.get(`/api/themes/${id}/share`)).json();
  expect(form.madeBy).toMatchObject({ publisher: "Fjord Studio", license: "MIT" });
  const r = await admin.post(`/api/themes/${id}/share`, { data: { ...form.details, id: "harbour", publisher: "Nordlys" } });
  expect(r.status()).toBe(400);
  expect((await r.json()).statusMessage).toBe('"harbour" belongs to Fjord Studio. Choose another short id.');
});

test("only people who manage themes get to any of it", async ({ playwright, baseURL }) => {
  const file = harbour("1.0.0");
  await list({ text: file });
  const { hash } = readTheme(file);
  const mine = (await rows())[0]!.id;
  const tester = await apiAs(playwright, baseURL!, "tester");
  const denied = [
    await tester.get("/api/themes/market"), await tester.get(`/api/themes/market/${hash}`), await tester.post("/api/themes/market/install", { data: { sha256: hash } }), await tester.post("/api/themes/market/refresh"),
    await tester.get(`/api/themes/${mine}/share`), await tester.post(`/api/themes/${mine}/share`, { data: {} }), await tester.get(`/api/themes/${mine}/update`), await tester.post(`/api/themes/${mine}/update`, { data: { sha256: hash } }), await tester.delete(`/api/themes/${mine}/update`),
  ];
  expect(denied.map((r) => r.status())).toEqual(denied.map(() => 403));
  await tester.dispose();
  expect((await admin.get(`/api/themes/market/${"0".repeat(64)}`)).status()).toBe(404);
});

test("a file that isn't the listed one is never used", async () => {
  // A version nobody asked for before: files are kept once they were right.
  const version = `7.0.${Date.now() % 1_000_000}`;
  const file = harbour(version);
  await list({ text: file });
  writeFileSync(join(FOLDER, "file-0.json"), file.replace("Fjord Studio", "Somebody"));
  const { hash } = readTheme(file);
  for (const r of [await admin.get(`/api/themes/market/${hash}`), await admin.post("/api/themes/market/install", { data: { sha256: hash } })]) {
    expect(r.status()).toBe(502);
    expect((await r.json()).statusMessage).toBe("The file isn't the one on the list, so it isn't used.");
  }
});
