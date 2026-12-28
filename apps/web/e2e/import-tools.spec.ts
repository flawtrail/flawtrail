import type { APIRequestContext, Page } from "@playwright/test";
import { ghostwriterLibrary, ghostwriterReport, sysreptorProject, sysreptorTemplate } from "../../../packages/core/test/tool-exports";
import { png, projectFiles, reportFiles, tarGz, templateFiles, zipOf } from "../test/tool-files";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Years of work from SysReptor or Ghostwriter: findings into an engagement,
// templates into the library, with their pictures and never twice.

const stamp = Date.now();
const mark = `(e2e ${stamp})`;
const SECOND_PROJECT = "77777777-7d0b-4a53-9a57-1f1d7c0f2b11";

interface Row { id: string; title: string; ref: string }
const ours = <T extends { title: string }>(items: T[]) => items.filter((f) => f.title.includes(mark));
const imported = async (api: APIRequestContext, engagementId: string) => ours(((await (await api.get(`/api/engagements/${engagementId}/findings`)).json()) as { items: Row[] }).items);
const templates = async (api: APIRequestContext) => ours(((await (await api.get("/api/finding-templates")).json()) as { templates: (Row & { language: string; category: string; severity: string; cwe: string })[] }).templates);
const dialogOf = (page: Page) => page.getByRole("dialog");
const pick = (page: Page, name: string, buffer: Buffer) => dialogOf(page).locator('input[type="file"]').first().setInputFiles({ name, mimeType: "application/octet-stream", buffer });
/** Titles that are this run's own. */
const named = <T extends { findings: { title?: string; data?: object }[] }>(json: T): T => ({ ...json, findings: json.findings.map((f) => (f.data ? { ...f, data: { ...f.data, title: `${(f.data as { title: string }).title} ${mark}` } } : { ...f, title: `${f.title} ${mark}` })) });

test("a SysReptor archive with two projects gives the findings of one, with pictures", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const other = named(sysreptorProject({ id: SECOND_PROJECT, name: "Mobile app 2024" }));
  try {
    await page.goto(`/engagements/${engagementId}/findings?import=1`);
    // The name says nothing. What is in it does.
    await pick(page, "download", tarGz({ ...projectFiles(named(sysreptorProject())), ...projectFiles(other, SECOND_PROJECT) }));
    const dialog = dialogOf(page);
    await expect(dialog.getByRole("button", { name: "Import 0 findings" })).toBeDisabled();
    await expect(dialog.locator("li[data-found]")).toHaveCount(0);
    await dialog.getByRole("combobox", { name: "Project" }).click();
    await page.getByRole("option", { name: /Customer portal 2025.*2 findings/ }).click();
    const first = dialog.locator("li[data-found]").filter({ hasText: "meter readings" });
    await expect(first).toContainText("CWE-639, 2 pictures, 1 piece of evidence");
    await first.getByRole("button", { name: /What is in/ }).click();
    await expect(first).toContainText("What Nordlys Energi says");
    await expectNoHorizontalOverflow(page);
    expect(await imported(admin, engagementId)).toEqual([]);

    await dialog.getByRole("button", { name: "Import 2 findings" }).click();
    await expect(dialog).toBeHidden();
    const [one] = (await imported(admin, engagementId)).filter((f) => f.title.includes("meter readings"));
    const f = (await (await admin.get(`/api/findings/${one!.id}`)).json()) as object;
    expect(f).toMatchObject({ state: "draft", source: "import", sourceDetail: "SysReptor, Customer portal 2025", severity: "high", cwe: "639", owasp: "A01:2021", evidence: [{ kind: "file", caption: "the log" }] });
    await page.goto(`/engagements/${engagementId}/findings/${one!.id}`);
    const picture = page.locator('.ProseMirror[aria-label="Description"] img').first();
    await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(640);

    // The other project has the same titles. Nothing of it is chosen.
    await page.goto(`/engagements/${engagementId}/findings?import=1`);
    await pick(page, "mobile.tar.gz", tarGz(projectFiles(other, SECOND_PROJECT)));
    await expect(dialog.getByText("Recognised as SysReptor project export: Mobile app 2024")).toBeVisible();
    await expect(dialog.getByText(`${one!.ref} already has this title.`)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 0 findings" })).toBeDisabled();
  } finally {
    for (const f of await imported(admin, engagementId)) await admin.delete(`/api/findings/${f.id}`);
    await admin.dispose();
  }
});

test("a Ghostwriter report without its evidence asks for it", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  try {
    await page.goto(`/engagements/${engagementId}/findings?import=1`);
    await pick(page, "report.json", Buffer.from(JSON.stringify(named(ghostwriterReport()))));
    const dialog = dialogOf(page);
    await expect(dialog.getByText("Recognised as Ghostwriter report: Nordlys Energi internal test")).toBeVisible();
    await expect(dialog.getByText("“Severe” was read as Critical.")).toBeVisible();
    await expect(dialog.getByText("2 files aren't in there:")).toBeVisible();
    // One of the two, and what was chosen stays chosen.
    await dialog.getByRole("checkbox", { name: /SMB signing/ }).press("Space");
    const add = dialog.locator("input[data-missing]");
    await add.setInputFiles({ name: "other.png", mimeType: "image/png", buffer: png(4, 4) });
    await expect(dialog.getByRole("alert")).toContainText("none of the findings use other.png");
    await add.setInputFiles({ name: "Cracked.png", mimeType: "image/png", buffer: png(300, 100) });
    await expect(dialog.getByText("One file isn't in there:")).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await add.setInputFiles({ name: "nmap.txt", mimeType: "text/plain", buffer: Buffer.from("22/tcp open") });
    await expect(dialog.getByText(/in there:/)).toHaveCount(0);
    await dialog.getByRole("button", { name: "Import 1 finding", exact: true }).click();

    // One finding opens at once.
    await expect(page).toHaveURL(/\/findings\/[^/?]+$/);
    await expect(page.locator('.ProseMirror[aria-label="Steps to reproduce"]')).toContainText("22/tcp open");
    const [one, ...more] = await imported(admin, engagementId);
    expect(more).toEqual([]);
    const f = (await (await admin.get(`/api/findings/${one!.id}`)).json()) as { evidence: object[] };
    expect(f).toMatchObject({ severity: "critical", sourceDetail: "Ghostwriter, Nordlys Energi internal test", affected: ["dc01.nordlys.example", "dc02.nordlys.example", "10.20.0.7"] });
    // Advice to the testers stays with them.
    expect(f.evidence).toMatchObject([{ caption: "Finding guidance", internal: true }]);
    const picture = page.locator('.ProseMirror[aria-label="Description"] img').first();
    await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(300);
  } finally {
    for (const f of await imported(admin, engagementId)) await admin.delete(`/api/findings/${f.id}`);
    await admin.dispose();
  }
});

test("templates come into the library in their languages, and not twice", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const json = sysreptorTemplate();
  json.translations = json.translations.map((t) => ({ ...t, data: { ...t.data, title: `${t.data.title} ${mark}` } }));
  try {
    await page.goto("/library/templates");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const dialog = dialogOf(page);
    await pick(page, "report.zip", zipOf(reportFiles()));
    await expect(dialog.getByRole("alert")).toContainText("open the engagement they are for");

    await pick(page, "templates.tar.gz", tarGz(templateFiles(json)));
    await expect(dialog.getByText("Recognised as SysReptor finding templates")).toBeVisible();
    await dialog.getByRole("textbox", { name: "Category" }).fill(`Crypto ${stamp}`);
    await expect(dialog.getByRole("combobox", { name: "Language" })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await dialog.getByRole("button", { name: "Import 2 templates" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`Weak TLS configuration ${mark}`)).toBeVisible();
    const saved = await templates(admin);
    expect(saved.map((t) => [t.language, t.category, t.cwe]).sort()).toEqual([["en", `Crypto ${stamp}`, "326"], ["nb", `Crypto ${stamp}`, "326"]]);
    // The picture is there for everyone who may read the template.
    const detail = (await (await admin.get(`/api/finding-templates/${saved.find((t) => t.language === "en")!.id}`)).json()) as { description: object };
    const assetId = /"assetId":"([^"]+)"/.exec(JSON.stringify(detail.description))![1]!;
    const tester = await apiAs(playwright, baseURL!, "tester");
    expect((await tester.get(`/api/assets/${assetId}`)).status()).toBe(200);
    await tester.dispose();

    // Again: marked, and not chosen. Archived ones count too.
    await admin.patch(`/api/finding-templates/${saved.find((t) => t.language === "nb")!.id}`, { data: { archived: true } });
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await pick(page, "templates.tar.gz", tarGz(templateFiles(json)));
    await expect(dialog.getByText("The library already has a template with this title.")).toBeVisible();
    await expect(dialog.getByText("The library has an archived template with this title.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 0 templates" })).toBeDisabled();
    await admin.patch(`/api/finding-templates/${saved.find((t) => t.language === "nb")!.id}`, { data: { archived: false } });
  } finally {
    for (const t of await templates(admin)) await admin.delete(`/api/finding-templates/${t.id}`);
    await admin.dispose();
  }
});

test("Ghostwriter's library comes in from its CSV, and says its own categories", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  try {
    await page.goto("/library/templates");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const dialog = dialogOf(page);
    const csv = ghostwriterLibrary(";").replace("LLMNR is on", `LLMNR is on ${mark}`).replace('Reflected ""XSS""', `Reflected ""XSS"" ${mark}`);
    await pick(page, "library.csv", Buffer.from(csv));
    await expect(dialog.getByRole("textbox", { name: "Category" })).toHaveCount(0);
    await dialog.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: /Norsk/ }).click();
    await dialog.getByRole("button", { name: "Import 2 templates" }).click();
    await expect(dialog).toBeHidden();
    expect((await templates(admin)).map((t) => [t.title, t.category, t.severity, t.language]).sort()).toEqual([[`LLMNR is on ${mark}`, "Network", "low", "nb"], [`Reflected "XSS" ${mark}`, "Web", "high", "nb"]]);
  } finally {
    for (const t of await templates(admin)) await admin.delete(`/api/finding-templates/${t.id}`);
    await admin.dispose();
  }
});

test("only who keeps the library can import into it, all or nothing", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const [owner, consultant] = [await apiAs(playwright, baseURL!, "owner"), await apiAs(playwright, baseURL!, "consultant")];
  const anyone = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL! } });
  const send = (api: APIRequestContext, list: object[]) => api.post("/api/finding-templates/import", { data: { templates: list } });
  const good = { title: `Good ${mark}`, severity: "low" };
  try {
    expect((await send(owner, [good])).status()).toBe(403);
    expect((await send(consultant, [good])).status()).toBe(403);
    expect((await send(anyone, [good])).status()).toBe(401);
    for (const wrong of [{ title: "" }, { cvssVector: "CVSS:3.1/AV:N" }, { references: ["javascript:alert(1)"] }, { language: "de" }, { impact: { type: "doc", content: [{ type: "nope" }] } }]) expect((await send(admin, [good, { ...good, ...wrong }])).status(), JSON.stringify(wrong)).toBe(400);
    expect((await send(admin, [])).status()).toBe(400);
    expect((await send(admin, Array.from({ length: 501 }, () => good))).status()).toBe(400);
    expect(await templates(admin)).toEqual([]);
    await page.goto("/library/templates");
    await expect(page.getByRole("button", { name: "Import", exact: true })).toBeVisible();
  } finally {
    for (const t of await templates(admin)) await admin.delete(`/api/finding-templates/${t.id}`);
    await Promise.all([admin.dispose(), owner.dispose(), consultant.dispose(), anyone.dispose()]);
  }
});
