import { themeToFiles } from "@flawtrail/plugin-kit/theme-files";
import { describe, expect, it } from "vitest";
import { checkThemeFiles } from "../src/theme/files";
import { BUILT_IN } from "./built-in";

const about = { id: "mossgate", name: "Mossgate", version: "1.0.0", description: "Quiet.", publisher: "Mossgate", license: "CC0-1.0" };
const theme = (over: Record<string, string> = {}, values: object = {}) => ({ "theme.json": JSON.stringify({ ...about, values }, null, 2), ...over });
const said = (files: Record<string, string>) => checkThemeFiles(files).problems.map((p) => `${p.file}:${p.line ?? ""} ${p.message}`);

describe("a theme as files", () => {
  it.each(BUILT_IN.map((t) => [t.name, t] as const))("%s, which comes with Flawtrail, is without problems", (_, t) => {
    expect(checkThemeFiles(themeToFiles(t))).toMatchObject({ problems: [], notes: [], theme: { id: t.id } });
  });

  it("has every problem with its file and line", () => {
    expect(said(theme({}, { colors: { primary: "red" }, cover: { titleSize: "big" } }))).toEqual([expect.stringMatching(/^theme\.json:10 /), expect.stringMatching(/^theme\.json:13 /)]);
    expect(said(theme({ "templates/cover.vue": "<div>\n  <nothing-here />\n</div>", "templates/footer.vue": "<p>{{ 1 + }}</p>" }))).toEqual([expect.stringMatching(/^templates\/cover\.vue:2 .*nothing-here/), expect.stringMatching(/^templates\/footer\.vue:1 /)]);
    expect(said(theme({ "settings.json": '{\n  "groups": [\n    { "title": "Cover", "fields": [\n      { "key": "bars", "label": "Bars", "type": "colour" }\n    ] }\n  ]\n}' }))).toEqual([expect.stringMatching(/^settings\.json:4 /)]);
    expect(said({ "theme.json": '{\n  "id": "a",\n}' })).toEqual([expect.stringMatching(/^theme\.json:3 /)]);
    expect(said(theme({ "template/cover.vue": "" }))).toEqual(["template/cover.vue: template/cover.vue isn't a file a theme has."]);
  });

  it("can have values that do nothing", () => {
    const { problems, notes } = checkThemeFiles(theme({}, { colours: {}, page: { margin: 3 }, settings: { bars: true } }));
    expect(problems).toEqual([]);
    expect(notes.map((n) => n.message)).toEqual(["There is no value called colours. It does nothing.", "There is no value called page.margin. It does nothing.", "settings.json has no setting called bars. It does nothing."]);
    expect(notes.map((n) => n.line)).toEqual([9, 11, 14]);
  });
});
