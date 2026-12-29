import { readFile } from "node:fs/promises";
import { loadTexts } from "@flawtrail/i18n/files";
import { expect, it } from "vitest";
import { OVERRIDABLE_COMPONENTS, componentShape } from "@flawtrail/core";
import { checkThemeFiles } from "../src/theme/files";

// What docs/THEME-CODE.md tells people to write has to work.

loadTexts();
const guide = (await readFile(new URL("../../../docs/THEME-CODE.md", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const blocks = [...guide.matchAll(/```(\w+)\n([\s\S]*?)```/g)].map((m) => ({ language: m[1]!, text: m[2]! }));

it("has examples that work", () => {
  const files: Record<string, string> = {
    "theme.json": JSON.stringify({ id: "guide", name: "Guide", version: "1.0.0", description: "From the guide.", publisher: "Mossgate", license: "CC0-1.0", values: {} }),
    "settings.json": JSON.stringify({ groups: [{ title: "Look", fields: [{ key: "accent", label: "Accent", type: "color", default: "#123456" }] }] }),
    "templates/cover.vue": "<report-page />",
  };
  for (const { language, text } of blocks) {
    const name = /^<!-- (\S+\.vue) -->/.exec(text)?.[1];
    if (name) files[name.includes("/") ? name : `templates/${name}`] = text;
    else if (language === "json" && text.includes('"properties"')) files["components/key-figure.json"] = text;
    else if (language === "html" && text.includes("sk-page-body")) files["templates/document.vue"] = `<theme-cover />\n${text}`;
    else if (language === "html" && text.includes("builtin(")) files["templates/header.vue"] = text;
  }
  expect(Object.keys(files).sort()).toEqual(["components/key-figure.json", "components/key-figure.vue", "components/severity-summary.vue", "settings.json", "templates/cover.docx.vue", "templates/cover.vue", "templates/document.vue", "templates/header.vue", "theme.json"]);
  expect(checkThemeFiles(files)).toMatchObject({ problems: [], notes: [] });
});

it("names what every built-in component works out", () => {
  const rows = OVERRIDABLE_COMPONENTS.map((name) => `| \`${name}\` | ${Object.keys(componentShape(name)!).filter((k) => k !== "values").map((k) => `\`${k}\``).join(", ")} |`);
  expect(guide).toContain(rows.join("\n"));
});
