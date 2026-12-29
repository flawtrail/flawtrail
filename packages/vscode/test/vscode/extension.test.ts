import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Code, kits, mossgate, shipped, workspace, type Options } from "./vscode";

let code: Code | undefined;
const folders: string[] = [];
const open = async (name: string, themes: Record<string, string>, options?: Options): Promise<string> => {
  const folder = workspace(name, themes);
  folders.push(folder);
  code = await Code.open(folder, options);
  return folder;
};
afterEach(async () => {
  await code?.close();
  code = undefined;
  for (const f of folders.splice(0)) rmSync(dirname(f), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
const change = (file: string, from: string, to: string) => {
  const text = readFileSync(file, "utf8");
  expect(text).toContain(from);
  writeFileSync(file, text.replace(from, to));
};
const soon = <T>(look: () => T | Promise<T>, timeout = 20_000) => vi.waitFor(look, { timeout, interval: 250 });

describe("the preview", () => {
  const button = () => code!.page.locator('.editor-actions [aria-label^="Open Preview"]').first();
  const close = () => code!.page.locator('.tab[aria-label^="Preview:"] [aria-label^="Close"]');
  const page = () => soon(() => {
    const [frame] = code!.previews();
    expect(frame).toBeDefined();
    return frame!;
  });
  const title = (text: string) => soon(async () => expect(await (await page()).locator(".cover-title h1, .fa-map-head h1").first().innerText()).toContain(text));

  it("is beside the code, follows what is saved and the colours of VS Code, and ends with its panel", async () => {
    const folder = await open("Mine og dine æøå", { "deeper/fernlight": shipped("fathom") });
    const cover = join(folder, "deeper/fernlight/templates/cover.vue");
    await code!.openFile("fernlight/templates/cover.vue");
    // VS Code draws its buttons a few times while it starts.
    await code!.page.waitForTimeout(1500);
    await code!.press(button());
    await title("Customer");
    expect(kits(folder)).toHaveLength(1);
    expect((await page()).url()).toMatch(/#dark&session=[0-9a-f]{32}$/);
    expect(await code!.page.locator(".editor-group-container.active .tab.active").getAttribute("data-resource-name")).toBe("cover.vue");

    change(cover, "{{ doc.title }}", "Kelpie {{ doc.title }}");
    await title("Kelpie");
    code!.set({ "workbench.colorTheme": "Default Light Modern" });
    await soon(async () => expect((await page()).url()).toMatch(/#light&session=[0-9a-f]{32}$/));

    await code!.press((await page()).getByRole("button", { name: "PDF" }));
    await soon(() => expect(readdirSync(code!.profile).filter((f) => f.endsWith(".pdf"))).toHaveLength(1), 40_000);

    // Again: the same one, not another.
    await code!.press(code!.page.locator('.tab[data-resource-name="cover.vue"]'));
    await code!.press(button());
    await code!.page.waitForTimeout(1000);
    expect(kits(folder)).toHaveLength(1);

    await code!.press(close());
    await soon(() => expect(kits(folder)).toEqual([]), 8000);
  });

  it("shows two themes at once, and a theme that is broken, and leaves nothing when the window closes", async () => {
    const folder = await open("work", { fernlight: shipped("fathom"), mossgate });
    writeFileSync(join(folder, "mossgate/styles.css"), "a { color: {{ nope( }}; }");
    await code!.openFile("fernlight/theme.json");
    await code!.run("Flawtrail: Open Preview");
    await code!.openFile("mossgate/theme.json");
    await code!.run("Flawtrail: Open Preview");
    await soon(() => expect(code!.previews()).toHaveLength(2));
    await soon(async () => expect(await Promise.all(code!.previews().map((f) => f.locator("body").innerText())).then((t) => t.join())).toContain("styles.css"));
    expect(kits(folder)).toHaveLength(2);
    await code!.close();
    code = undefined;
    await soon(() => expect(kits(folder)).toEqual([]), 8000);
  });

  it("leaves nothing when its panel closes before it has started, or when VS Code is killed", async () => {
    const folder = await open("work", { fernlight: shipped("fathom") });
    await code!.openFile("fernlight/theme.json");
    await code!.run("Flawtrail: Open Preview");
    await code!.press(close());
    await code!.page.waitForTimeout(1500);
    await soon(() => expect(kits(folder)).toEqual([]), 8000);
    expect(await code!.page.locator(".notification-toast").count()).toBe(0);

    await code!.run("Flawtrail: Open Preview");
    await page();
    expect(kits(folder)).toHaveLength(1);
    await code!.kill();
    await soon(() => expect(kits(folder)).toEqual([]), 15_000);
  });

  it("says why it has stopped, and starts again", async () => {
    const folder = await open("work", { fernlight: shipped("fathom") });
    await code!.openFile("fernlight/theme.json");
    await code!.run("Flawtrail: Open Preview");
    await page();
    process.kill(Number(kits(folder)[0]!.split(" ")[0]), "SIGKILL");
    await code!.notice("The preview of fernlight has stopped.").waitFor();
    await code!.press(code!.page.getByRole("button", { name: "Start Again" }));
    await title("Customer");
  });
});

describe("the view at the side", () => {
  const rows = () => code!.page.locator('.pane-body [role="treeitem"]');
  const row = (name: string) => rows().filter({ hasText: name }).first();
  const show = () => code!.press(code!.page.locator('.activitybar [aria-label="Flawtrail"]').first());

  it("has every theme with what can be done with it, but no copies that a program left, and shows a report of one's own", async () => {
    const folder = await open("work", { fernlight: shipped("fathom"), ".checks/copy": shipped("fathom") });
    writeFileSync(join(folder, "portal.json"), JSON.stringify({ title: "Kelpie portal", findings: [] }));
    await show();
    await soon(async () => expect(await rows().allInnerTexts()).toEqual(["Fathomfernlight", "Open Preview", "Reportmade-up", "Check All Pages", "Make a PDF", "Make a Word File", "Pack for Flawtrail"]));

    await code!.press(row("Open Preview"));
    const title = (text: string) => soon(async () => expect(await code!.previews()[0]!.locator(".cover-title h1, .fa-map-head h1").first().innerText()).toContain(text));
    await title("Customer");
    await code!.press(row("Report"));
    await code!.answer("A file of your own");
    await code!.answer(join(folder, "portal.json"));
    await title("Kelpie portal");
    expect(code!.previews()).toHaveLength(1);
    await row("portal.json").waitFor();
    await code!.press(row("Report"));
    await code!.answer("Made-up reports");
    await title("Customer");
    await soon(() => expect(kits(folder)).toHaveLength(1), 8000);
  });

  it("says how to begin in a folder without a theme", async () => {
    await open("empty", {});
    await show();
    await code!.page.getByText("There is no report theme in this folder yet.").waitFor();
    await code!.press(code!.page.locator(".pane-body").getByRole("button", { name: "New Theme" }));
    await code!.page.locator(".quick-input-widget:visible", { hasText: "A small theme" }).waitFor();
  });
});

describe("problems", () => {
  it("are at their line, whoever changes the file, and go when it is right again", async () => {
    const folder = await open("Mine og dine æøå", { "deeper/fernlight": shipped("fathom") });
    const cover = join(folder, "deeper/fernlight/templates/cover.vue");
    await code!.openFile("cover.vue");
    expect(await code!.problems()).toEqual([]);
    const right = readFileSync(cover, "utf8");
    writeFileSync(cover, `<p>\n  {{ doc.title }\n</p>\n<b>{{ alert(1) }}</b>\n`);
    await soon(async () => expect((await code!.problems()).join("\n")).toMatch(/cover\.vue.*\n.*Flawtrail.*Ln \d/));
    writeFileSync(cover, right);
    await soon(async () => expect(await code!.problems()).toEqual([]));
  });

  it("stay away from a theme.json of something else, and of any file that nobody opened", async () => {
    const folder = await open("site", { broken: mossgate });
    writeFileSync(join(folder, "broken/styles.css"), "a { ");
    writeFileSync(join(folder, "theme.json"), '{\n  "$schema": "https://example.com/theme.json",\n  "version": 3,\n  "settings": { }\n}\n');
    await code!.openFile("site/theme.json").catch(() => code!.openFile("theme.json"));
    await code!.page.waitForTimeout(2000);
    expect((await code!.problems()).filter((p) => p.includes("Flawtrail"))).toEqual([]);
  });
});

describe("the JSON files of a theme", () => {
  it.each(["", '  "$schema": "https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/theme.schema.json",\n'])("are completed and checked while somebody types %s", async (line) => {
    const folder = await open("work", { fernlight: shipped("fathom") });
    change(join(folder, "fernlight/theme.json"), "{", `{\n${line}`);
    await code!.openFile("fernlight/theme.json");
    await code!.page.waitForTimeout(1500);
    expect((await code!.problems()).filter((p) => /schema/.test(p))).toEqual([]);
    await code!.press(code!.page.locator('.tab[data-resource-name="theme.json"]'));
    const keys = code!.page.keyboard;
    await keys.press("Control+Home");
    await keys.press("End");
    await keys.press("Enter");
    await keys.type('"', { delay: 40 });
    await soon(async () => expect(await code!.suggestions()).toContain("assets"));
    await keys.type('x": 1,', { delay: 40 });
    await soon(async () => expect((await code!.problems()).join()).toContain("Property x is not allowed."));
    expect(readFileSync(join(folder, "fernlight/theme.json"), "utf8")).not.toContain('"x"');
  });
});

describe("templates", () => {
  it("are completed with what the kit and the theme have, and explained", async () => {
    const folder = await open("work", { mossgate });
    writeFileSync(join(folder, "mossgate/templates/try.vue"), "\n");
    await code!.openFile("mossgate/templates/try.vue");
    const keys = code!.page.keyboard;
    // Again when nothing comes: right after the start the editor may not have the keyboard yet.
    const typed = (text: string) => soon(async () => {
      await keys.press("Control+A");
      await keys.type(text, { delay: 30 });
      const found = await code!.suggestions();
      expect(found).not.toEqual([]);
      return found;
    });
    expect(await typed("<")).toEqual(expect.arrayContaining(["theme-key-figure", "report-page", "severity-summary"]));
    expect(await typed("<severity-summary ")).toEqual(expect.arrayContaining(["show", ":bar", "v-if"]));
    expect(await typed('<severity-summary show="')).toEqual(["all", "open"]);
    expect(await typed("{{ doc.")).toEqual(expect.arrayContaining(["title", "customer"]));
    expect(await typed('<i v-for="f in findings">{{ f.sev')).toEqual(["severity", "severityLabel"]);
    await keys.press("Control+A");
    await keys.type("<p>{{ doc.title }}</p>", { delay: 20 });
    for (let i = 0; i < " }}</p>".length + 2; i++) await keys.press("ArrowLeft");
    await keys.press("Control+K");
    await keys.press("Control+I");
    await code!.page.locator(".monaco-hover", { hasText: "title: text" }).waitFor();
  });
});

describe("styles.css", () => {
  it("has what VS Code knows about CSS, and no errors for {{ }}", async () => {
    await open("work", { mossgate });
    await code!.openFile("mossgate/styles.css");
    const keys = code!.page.keyboard;
    await keys.press("Control+Home");
    await keys.type(".x { color: {{ mix(tokens.colors.primary, '#fff', 0.5) }}; text-al", { delay: 20 });
    await soon(async () => expect(await code!.suggestions()).toContain("text-align"));
    expect((await code!.problems()).filter((p) => /expected/.test(p))).toEqual([]);
  });
});

describe("commands", () => {
  const THEME = ["Check All Pages", "Choose the Report", "Make a PDF", "Make a Word File", "Open Preview", "Pack for Flawtrail"];
  const ALWAYS = ["Focus on Report Themes View", "New Theme", "Open a Theme File as a Folder"];
  const named = (names: string[]) => names.map((n) => `Flawtrail: ${n}`).sort();

  it("make a theme in a folder without one, pack it, and open the file again", async () => {
    const folder = await open("Nordlys Energi", {});
    writeFileSync(join(folder, "theme.json"), "{}");
    await code!.openFile("theme.json");
    await soon(async () => expect((await code!.commands()).sort()).toEqual(named(ALWAYS)));
    await code!.run("Flawtrail: New Theme");
    await code!.answer("A small theme");
    await code!.answer("Kelpie Pay");
    await code!.answer("Kelpie Pay AS");
    await code!.answer("#1f5a6e");
    await code!.answer("themes/kelpie pay");
    const made = join(folder, "themes/kelpie pay");
    await soon(() => expect(JSON.parse(readFileSync(join(made, "theme.json"), "utf8"))).toMatchObject({ name: "Kelpie Pay", publisher: "Kelpie Pay AS", values: { colors: { primary: "#1f5a6e" } } }));
    await soon(async () => expect((await code!.commands()).sort()).toEqual(named([...THEME, ...ALWAYS])));

    await code!.run("Flawtrail: Pack for Flawtrail");
    await code!.answer(join(folder, "kelpie.flawtrail-theme.json"));
    await code!.notice("choose Settings, Report themes, Import").waitFor();
    expect(JSON.parse(readFileSync(join(folder, "kelpie.flawtrail-theme.json"), "utf8"))).toMatchObject({ name: "Kelpie Pay" });
  });

  it("make the PDF and the Word file", async () => {
    const folder = await open("work", { mossgate });
    await code!.openFile("mossgate/theme.json");
    await code!.run("Flawtrail: Make a PDF");
    await code!.answer(join(folder, "a report.pdf"));
    await code!.notice("a report.pdf is ready").waitFor({ timeout: 60_000 });
    expect(readFileSync(join(folder, "a report.pdf")).subarray(0, 4).toString()).toBe("%PDF");
    await code!.run("Flawtrail: Make a Word File");
    await code!.answer(join(folder, "a report.docx"));
    await code!.notice("a report.docx is ready").waitFor({ timeout: 60_000 });
    expect(readFileSync(join(folder, "a report.docx")).subarray(0, 2).toString()).toBe("PK");
  });

  it("say what is missing on a computer without a browser", async () => {
    const folder = await open("work", { mossgate }, { settings: { "flawtrail.chromePath": "C:/nothing/here.exe" } });
    await code!.openFile("mossgate/theme.json");
    await code!.run("Flawtrail: Make a PDF");
    await code!.answer(join(folder, "a.pdf"));
    await code!.notice("The setting Chrome Path says C:/nothing/here.exe, and there is nothing there.").waitFor();
    await code!.press(code!.page.getByRole("button", { name: "Choose a Browser" }));
    await code!.page.getByText("The Chrome, Edge or Chromium that makes").waitFor();
  });
});

describe("a folder that nobody trusts", () => {
  it("starts nothing by itself, only what somebody chooses", async () => {
    const folder = await open("work", { fernlight: shipped("fathom") }, { trusted: false });
    await code!.openFile("fernlight/templates/cover.vue");
    change(join(folder, "fernlight/templates/cover.vue"), "<", "< <");
    await code!.page.waitForTimeout(2500);
    expect(await code!.problems()).toEqual([]);
    expect(kits(folder)).toEqual([]);
    await code!.run("Flawtrail: Open Preview");
    await soon(() => expect(code!.previews()).toHaveLength(1));
  });
});
