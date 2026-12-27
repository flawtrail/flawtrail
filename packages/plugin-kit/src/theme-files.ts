import { z } from "zod";
import type { SharedTheme } from "./theme.ts";

// A report theme as files in a folder, the way it is written:
//
//   theme.json            what it is, and its values
//   templates/<name>.vue  its layout, with styles.css and settings.json beside
//                         the folder
//   components/<name>/    a component it uses: component.json, template.vue
//                         and styles.css
//   assets/               its fonts and pictures, named in theme.json
//   CHANGELOG.md          what is new, with a section for each version
//
// Apart from theme-folder.ts, which reads the disk, so Storybook can use it too.

/** What `code` is in a theme's values, as the theme engine wants it. */
const CODE_FORMAT = "flawtrail-theme-code@1";

const themeJson = z.strictObject({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  publisher: z.string(),
  license: z.string(),
  source: z.string().optional(),
  minFlawtrail: z.string().optional(),
  /** Which values are made up. */
  demo: z.array(z.string()).default([]),
  /** Colours, fonts, sizes. What isn't here is as Flawtrail has it. */
  values: z.record(z.string(), z.unknown()),
  assets: z.array(z.strictObject({ id: z.string(), name: z.string(), file: z.string().startsWith("assets/"), license: z.string().optional() })).default([]),
});

/** What a folder can hold, and nothing else: a file with a typing error in its name would be missed. */
const FILES = /^(?:theme\.json|settings\.json|styles\.css|CHANGELOG\.md|README\.md|templates\/[a-z][a-z0-9-]*\.vue|components\/[a-z][a-z0-9-]*\/(?:component\.json|template\.vue|styles\.css)|assets\/[^/]+)$/;

/** The theme in these files, by their path in the folder. Text is text, and what is under assets/ is base64. */
export function themeFromFiles(files: Record<string, string>): Omit<SharedTheme, "format"> {
  const odd = Object.keys(files).find((f) => !FILES.test(f));
  if (odd) throw new Error(`${odd} isn't a file a theme has.`);
  const json = (file: string): unknown => {
    try {
      return JSON.parse(files[file] ?? "null");
    } catch {
      throw new Error(`${file} isn't valid JSON.`);
    }
  };
  const said = themeJson.safeParse(json("theme.json"));
  if (!said.success) throw new Error(`theme.json ${said.error.issues[0]!.path.join(".")}: ${said.error.issues[0]!.message}`);
  const { values, assets, ...about } = said.data;
  if ("code" in values) throw new Error("The code of a theme goes in templates/, styles.css and settings.json, not in theme.json.");

  const inside = (folder: string) => Object.keys(files).filter((f) => f.startsWith(`${folder}/`)).sort();
  const templates = Object.fromEntries(inside("templates").map((f) => [f.slice("templates/".length, -".vue".length), files[f]!]));
  const { "styles.css": styles = "" } = files;
  if (!Object.keys(templates).length && (styles || files["settings.json"])) throw new Error("styles.css and settings.json belong to templates, and there are none.");
  const code = Object.keys(templates).length ? { format: CODE_FORMAT, templates, styles, settings: json("settings.json") ?? { groups: [] } } : null;

  const unused = inside("assets").find((f) => !assets.some((a) => a.file === f));
  if (unused) throw new Error(`${unused} isn't in the list of assets in theme.json.`);
  const names = [...new Set(inside("components").map((f) => f.split("/")[1]!))];
  return {
    ...about,
    tokens: { ...values, ...(code && { code }) },
    components: names.map((name) => {
      const at = `components/${name}`;
      if (!files[`${at}/component.json`] || !files[`${at}/template.vue`]) throw new Error(`${at} needs a component.json and a template.vue.`);
      return { ...(json(`${at}/component.json`) as object), name, template: files[`${at}/template.vue`]!, css: files[`${at}/styles.css`] ?? "" };
    }),
    assets: assets.map(({ file, ...a }) => {
      if (!files[file]) throw new Error(`${file} is missing.`);
      return { ...a, data: files[file] };
    }),
  };
}
