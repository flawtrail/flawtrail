import { readFile } from "node:fs/promises";
import type { APIRequestContext, FrameLocator, Page } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";
import { installBundled, remove, run } from "./plugin-helpers";

// A CSV file that nothing knows: an administrator describes it once in Settings,
// and after that it is imported like any other scan. How files are read is
// tested in plugins/scanners/test/formats.test.ts.

// As a Norwegian Excel saves it: semicolons, decimal commas and Windows-1252.
const PHISHING = Buffer.from(
  `Tittel;Hastegrad;Bruker;Beskrivelse;Status
Klikket på lenken;Haster;kari@nordlys.example;"Kari åpnet ""Ny lønn"";
og skrev inn passordet.";Åpen
Klikket på lenken;Haster;ola@nordlys.example;Ola åpnet lenken.;Åpen
Meldte ikke fra;Blå;liv@nordlys.example;=1+1;Åpen
Svarte på e-posten;Lav;per@nordlys.example;;Lukket
`,
  "latin1",
);
const SETTINGS = "/settings/plugins/scanners/formats";
const screen = (page: Page) => page.frameLocator('iframe[title^="Your own CSV formats"]');
const choose = (box: FrameLocator, name: string, buffer: Buffer) => box.locator("#file").setInputFiles({ name, mimeType: "text/csv", buffer });

let admin: APIRequestContext;
let engagement: string;
test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  await remove(admin, "scanners");
  await installBundled(admin, "scanners");
  engagement = (await (await admin.post("/api/engagements", { data: { title: "Phishing (e2e)", type: "red_team", systemIds: [] } })).json()).id;
  expect(engagement).toBeTruthy();
});
test.afterAll(async () => {
  await admin.delete(`/api/engagements/${engagement}`);
  await remove(admin, "scanners");
  await admin.dispose();
});

const upload = async (buffer: Buffer, tool?: string, name = "export.csv") => {
  const r = await admin.post(`/api/engagements/${engagement}/imports`, { multipart: { file: { name, mimeType: "text/csv", buffer }, ...(tool && { tool }) } });
  return { status: r.status(), body: await r.json() };
};

test("a format goes from an example to an import", async ({ page }) => {
  // Nobody knows the file, and the message says where to go.
  expect(await upload(PHISHING)).toMatchObject({ status: 400, body: { message: "Flawtrail doesn't recognise the columns in this file. If the file is from a scanner in the list, choose that scanner and import it again. Otherwise an administrator can add the format in Settings, Plugins, More scanners." } });
  await page.goto(`/engagements/${engagement}/triage?import=1`);
  await page.getByRole("dialog").getByRole("link", { name: "Describe it once in More scanners" }).click();
  await expect(page).toHaveURL(SETTINGS);
  const box = screen(page);

  // An example is read in the browser, and most of the form is filled in.
  await choose(box, "phishing-export_2026-12-01.csv", PHISHING);
  await expect(box.getByLabel("Name", { exact: true })).toHaveValue("Phishing export");
  await expect(box.getByLabel("Title", { exact: true })).toHaveValue("column:Tittel");
  await expect(box.getByLabel("Target", { exact: true })).toHaveValue("column:Bruker");
  await box.getByLabel("Severity", { exact: true }).selectOption("Hastegrad");
  const out = box.getByRole("complementary", { name: "What comes out" });
  await expect(out).toContainText("3 findings from 4 rows");
  await expect(box.getByLabel("What “Haster” means")).toHaveValue("critical");
  await expect(box.getByLabel("What “Lav” means")).toHaveValue("low");

  // A word that isn't clear has to be decided.
  await box.getByRole("button", { name: "Save the format" }).click();
  await expect(box.getByRole("status")).toHaveText("Say what “Blå” means, under Severities.");
  await box.getByLabel("What “Blå” means").selectOption("Medium");
  await box.getByLabel("Recommendation", { exact: true }).selectOption("The same text for every finding");
  await box.getByLabel("Recommendation: the text for every finding").fill("Train people to report.");
  await box.getByRole("button", { name: "Leave rows out" }).click();
  await box.getByRole("checkbox", { name: "Lukket" }).check();
  await expect(out).toContainText("2 findings from 4 rows");
  await expect(out).toContainText("1 row was left out: the format says so.");
  await out.getByText("Meldte ikke fra").click();
  await expect(out).toContainText("=1+1");
  await expect(out).toContainText("Train people to report.");
  await expectNoHorizontalOverflow(page);
  await box.getByLabel("Name", { exact: true }).fill("Vårt phishing-verktøy");
  await box.getByRole("button", { name: "Save the format" }).click();
  await expect(box.getByRole("listitem").filter({ hasText: "Vårt phishing-verktøy" })).toContainText("5 columns: Tittel, Hastegrad, Bruker, Beskrivelse, Status");

  // Nothing of the example is stored.
  const stored = await prisma.pluginStore.findMany({ where: { pluginId: "scanners" } });
  expect(stored.map((s) => s.key)).toEqual(["format:vart-phishing-verktoy"]);
  expect(JSON.stringify(stored[0]!.value)).not.toContain("nordlys");
  const log = await prisma.activityEvent.findMany({ where: { action: "changed_plugin_format", entityId: "scanners" }, orderBy: { createdAt: "desc" }, take: 1 });
  expect(log[0]!.metadata).toMatchObject({ format: "Vårt phishing-verktøy", change: "added" });

  // The next file is recognised, and a second time gives nothing new.
  await page.goto(`/engagements/${engagement}/triage?import=1`);
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=file]").setInputFiles({ name: "december.csv", mimeType: "text/csv", buffer: PHISHING });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog.getByText("as Vårt phishing-verktøy results.")).toBeVisible();
  await expect(dialog.locator("dd").first()).toHaveText("2");
  expect(await upload(PHISHING)).toMatchObject({ status: 200, body: { created: 0, unchanged: 2, toolLabel: "Vårt phishing-verktøy" } });
  const { items } = (await (await admin.get(`/api/findings?engagement=${engagement}`)).json()) as { items: { title: string; severity: string }[] };
  expect(items.map((f) => [f.severity, f.title]).sort()).toEqual([["critical", "Klikket på lenken"], ["medium", "Meldte ikke fra"]]);
});

test("a format is shared, copied, turned off and deleted, and two that fit need a choice", async ({ page }) => {
  await page.goto(SETTINGS);
  const box = screen(page);
  const row = (name: string) => box.getByRole("listitem").filter({ hasText: name });
  await expect(row("Vårt phishing-verktøy")).toBeVisible();

  const downloading = page.waitForEvent("download");
  await box.getByRole("button", { name: "Save as a file: Vårt phishing-verktøy" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe("vart-phishing-verktoy.flawtrail-csv-format.json");
  const shared = JSON.parse(await readFile(await file.path(), "utf8")) as object;

  // Somebody else's file is looked through first.
  await choose(box, "shared.json", Buffer.from(JSON.stringify({ ...shared, fields: {} })));
  await expect(box.getByRole("alert")).toHaveText("This format can't be used: it doesn't say where the title is.");
  await choose(box, "shared.json", Buffer.from(JSON.stringify({ ...shared, label: "<img src=x>" })));
  await expect(box.getByText("Look through it before you save it.")).toBeVisible();
  await expect(box.getByLabel("What “Haster” means")).toHaveValue("critical");
  await box.getByRole("button", { name: "Save the format" }).click();
  await expect(row("<img src=x>")).toBeVisible();
  await expect(box.getByText("“<img src=x>” and “Vårt phishing-verktøy” have the same columns", { exact: false })).toBeVisible();

  const both = await upload(PHISHING);
  expect(both).toMatchObject({ status: 400, body: { message: "“<img src=x>” and “Vårt phishing-verktøy” both fit this file. Choose the right one under Scanner and import it again." } });
  expect(await upload(PHISHING, "plugin:scanners:csv:vart-phishing-verktoy")).toMatchObject({ status: 200, body: { unchanged: 2 } });

  // Off, it isn't used at all.
  await row("<img src=x>").getByRole("checkbox", { name: "On" }).uncheck();
  await expect(box.getByText("have the same columns", { exact: false })).toHaveCount(0);
  expect((await upload(PHISHING)).status).toBe(200);
  await box.getByRole("button", { name: "Delete: <img src=x>" }).click();
  await box.getByRole("button", { name: "Delete the format" }).click();
  await expect(row("<img src=x>")).toHaveCount(0);

  await box.getByRole("button", { name: "Copy: Vårt phishing-verktøy" }).click();
  await expect(box.getByLabel("Name", { exact: true })).toHaveValue("Vårt phishing-verktøy (2)");
  await box.getByRole("button", { name: "All formats" }).click();
  await box.getByRole("button", { name: "Leave without saving" }).click();
  await expect(box.getByRole("listitem")).toHaveCount(1);
});

test("only who manages plugins sees or changes formats", async ({ page, playwright, baseURL }) => {
  const tester = await apiAs(playwright, baseURL!, "tester");
  try {
    for (const place of [{}, { settings: true }]) expect((await run(tester, "scanners", { name: "listFormats", ...place } as Parameters<typeof run>[2])).status, JSON.stringify(place)).toBeGreaterThanOrEqual(403);
    expect((await run(tester, "scanners", { name: "saveFormat", settings: true, input: {} } as Parameters<typeof run>[2])).status).toBe(403);
    // Also for an administrator, only from Settings.
    expect((await run(admin, "scanners", { name: "listFormats" })).status).toBe(404);
    expect((await tester.get("/api/plugins/scanners/views/formats")).status()).toBe(404);
    // They import with the formats.
    const ui = (await (await tester.get("/api/plugins/ui")).json()) as { id: string; addsFormats: string; importers: { label: string }[]; views: unknown[] }[];
    const scanners = ui.find((p) => p.id === "scanners")!;
    expect(scanners).toMatchObject({ addsFormats: "", views: [] });
    expect(scanners.importers.map((i) => i.label)).not.toContain("Your own CSV formats");
  } finally {
    await tester.dispose();
  }
  await page.goto("/settings/plugins/scanners");
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(SETTINGS);
  await expect(screen(page).getByRole("button", { name: "Choose a file" })).toBeVisible();
});
