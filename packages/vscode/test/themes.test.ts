import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pageProblemsOf, problemsOf, progressOf, summary, type Check, type PageFinding } from "../src/problems";
import { hasSchema, namesItsSchema, schemaAt } from "../src/schemas";
import { folderName, inside, isPart, isThemeJson, themeAround } from "../src/themes";

const theme = { id: "mossgate", name: "Mossgate", version: "1.0.0", description: "", publisher: "Mossgate", license: "MIT", values: {} };

describe("which folders are themes", () => {
  it("knows a theme by what is in theme.json, also when that is half written", () => {
    expect(isThemeJson(JSON.stringify(theme))).toBe(true);
    expect(isThemeJson(`${JSON.stringify(theme, null, 2).slice(0, -2)},,,`)).toBe(true);
    expect(isThemeJson('{ "$schema": "https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/theme.schema.json" }')).toBe(true);
  });
  it.each([
    ["WordPress", '{ "$schema": "https://schemas.wp.org/trunk/theme.json", "version": 3, "settings": {}, "styles": {} }'],
    ["an editor's colours", '{ "name": "Night", "type": "dark", "colors": {}, "tokenColors": [] }'],
    ["an empty file", ""],
  ])("leaves the theme.json of %s alone", (_, text) => expect(isThemeJson(text)).toBe(false));

  it("finds the nearest theme around a file, and never one beside it", () => {
    const root = join("/work", "Mine og dine", "blåbær");
    const themes = [root, join(root, "deeper", "fernlight"), join(root, "deeper", "fern")];
    expect(themeAround(themes, join(root, "templates", "cover.vue"))).toBe(root);
    expect(themeAround(themes, join(root, "deeper", "fernlight", "theme.json"))).toBe(themes[1]);
    expect(themeAround(themes, root)).toBe(root);
    expect(themeAround(themes, `${root}-2${join("/", "theme.json")}`)).toBeUndefined();
  });
  it("knows what is in a folder", () => {
    expect(inside(join("/a", "b"), join("/a", "b", "templates", "cover.vue"))).toBe("templates/cover.vue");
    expect(inside(join("/a", "b"), join("/a", "b", "..", "c"))).toBeUndefined();
    expect(inside(join("/a", "b"), join("/a", "b"))).toBeUndefined();
    expect(inside(join("/a", "b"), join("/a", "b", "..notes"))).toBe("..notes");
    expect([isPart("assets/logo.svg"), isPart(".git/index"), isPart("templates/.cover.vue.swp")]).toEqual([true, false, false]);
  });
  it("makes a folder's name of any name", () => {
    expect(["Kelpie Pay", " Nordlys Energi! ", "Blåbær / Sør", "???", "../up"].map(folderName)).toEqual(["kelpie-pay", "nordlys-energi", "blåbær-sør", "my-theme", "up"]);
  });
});

describe("what the check says", () => {
  const finding: PageFinding = { kind: "cut-off", page: 3, element: "<h1>", from: "templates/cover.vue:12", message: "The text is cut off.", fix: "Make it smaller.", report: "5-en", times: 5 };
  const check: Check = {
    theme: "Mossgate",
    problems: [{ file: "templates/cover.vue", line: 4, column: 7, message: "</b> closes nothing." }, { file: "theme.json", message: "No id." }],
    notes: [{ file: "settings.json", line: 2, message: "Nothing reads this." }],
    visual: { findings: [finding, { ...finding, from: undefined, unsure: true, times: 1 }], reports: [{ report: "5-en", pages: 9, sheets: [] }, { report: "0-en", pages: 4, sheets: [] }] },
  };
  it("is at its file and line", () => {
    expect(problemsOf(check)).toEqual([
      { file: "templates/cover.vue", line: 3, column: 6, message: "</b> closes nothing.", level: "error" },
      { file: "theme.json", line: 0, column: 0, message: "No id.", level: "error" },
      { file: "settings.json", line: 1, column: 0, message: "Nothing reads this.", level: "information" },
    ]);
  });
  it("says on which page, what to do, and how often", () => {
    expect(pageProblemsOf(check)).toEqual([
      { file: "templates/cover.vue", line: 11, column: 0, level: "warning", kind: "cut-off", message: "<h1> The text is cut off. Make it smaller. (Page 3 of 5-en, and 4 more)" },
      { file: "theme.json", line: 0, column: 0, level: "information", kind: "cut-off", message: "<h1> The text is cut off. Make it smaller. (Page 3 of 5-en)" },
    ]);
    expect(summary(check)).toBe("Mossgate: 1 thing to put right on 13 pages. Look at 1 more yourself.");
    expect(summary({ ...check, visual: { ...check.visual!, findings: [] } })).toBe("Mossgate: nothing wrong was found on 13 pages.");
  });
  it("reads how far it is, and nothing else", () => {
    expect(progressOf("  3 of 10: 5-en, 9 pages")).toEqual({ message: "3 of 10: 5-en, 9 pages", done: 3, of: 10 });
    expect(progressOf("Something else")).toBeUndefined();
  });
});

describe("the schemas", () => {
  it("are for three kinds of files", () => {
    expect(["theme.json", "settings.json", "components/key-figure.json", "components/key-figure.vue", "assets/theme.json", undefined].map(hasSchema)).toEqual([true, true, true, false, false, false]);
  });
  it("are the same under the address that the kit writes in a file", () => {
    const kit = "https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/";
    expect(["flawtrail:/theme", `${kit}theme.schema.json`, `${kit}settings.schema.json`, "https://example.com/other.json", "..\\..\\theme"].map(schemaAt)).toEqual(["theme", "theme", "settings", undefined, undefined]);
  });
  it("leave a file alone when VS Code gets the one it names", () => {
    const names = (address: string) => `{\n  "$schema": "${address}",\n  "id": "x" }`;
    const ours = "https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/theme.schema.json";
    const vscode = (settings: Record<string, unknown>) => ({ get: <T>(key: string) => settings[key] as T });
    const now = vscode({ enable: true, trustedDomains: { "https://json-schema.org/": true } });
    const theirs = "https://example.com/schemas/theme.schema.json";
    expect(namesItsSchema('{ "id": "x" }', now)).toBe(false);
    expect(namesItsSchema(names(ours), now)).toBe(true);
    expect(namesItsSchema(names(theirs), now)).toBe(false);
    expect(namesItsSchema(names("../schemas/theme.schema.json"), now)).toBe(true);
    expect(namesItsSchema(names(theirs), vscode({ trustedDomains: { "https://example.com/": true } }))).toBe(true);
    expect(namesItsSchema(names(theirs), vscode({}))).toBe(true);
    expect(namesItsSchema(names(ours), vscode({ enable: false }))).toBe(false);
  });
  it("are at addresses that VS Code trusts, since package.json names them, and match no file of any project there", () => {
    const { contributes } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { contributes: { jsonValidation: { fileMatch: string; url: string }[] } };
    expect(contributes.jsonValidation.map((v) => v.url).sort()).toEqual(["component", "report", "settings", "theme"].map((name) => `https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/${name}.schema.json`));
    expect(new Set(contributes.jsonValidation.map((v) => v.fileMatch))).toEqual(new Set(["!/**"]));
  });
});
