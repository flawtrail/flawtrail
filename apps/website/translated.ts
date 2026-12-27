import { fileURLToPath } from "node:url";
import { flatten, isTranslated } from "@flawtrail/i18n/check";
import { pathOf, readTexts } from "@flawtrail/i18n/files";
import { SOURCE } from "@flawtrail/i18n";
import { filledIn, written } from "@flawtrail/i18n/vite";
import { LANGUAGES, TRANSLATED, type Language, type PageName } from "./app/utils/languages.ts";

// How the texts in locales get into the pages. The files are as those of the app
// (docs/TRANSLATING.md), and the same tool looks after them.
const PREFIX = "#locales/";
export const LOCALES = fileURLToPath(new URL("./locales", import.meta.url));

/** Every page in every language that has it. `dir`: where the pages are, one file for all languages, called as in English. */
export function pagesIn(dir: string, languages: readonly Language[] = LANGUAGES) {
  return languages.flatMap(({ code, pages }) =>
    (Object.keys(TRANSLATED) as PageName[]).flatMap((page) => {
      const path = pages[page];
      if (!path) return [];
      const file = `${dir.replaceAll("\\", "/")}/${languages[0]!.pages[page]!.slice(1) || "index"}.vue`;
      const texts = ["frame", ...TRANSLATED[page]];
      // Outside of the setup, because the frame around the page is drawn before the page is.
      const content = `<script lang="ts">
import { bringTexts } from "#site/composables/useTexts";
${texts.map((name) => `import ${name} from "${PREFIX}${code}/${name}";`).join("\n")}

bringTexts(${JSON.stringify(code)}, { ${texts.join(", ")} });
</script>
<script setup lang="ts">
import Page from ${JSON.stringify(file)};
</script>

<template><Page /></template>
`;
      return [{ language: code, page, path, content }];
    }),
  );
}

/** The texts that a page lacks in a language. Empty ones are shown in English, which is fine in the frame and not on a page that says it is in that language. */
export function untranslated(language: string, page: PageName, dir = LOCALES): string[] {
  return TRANSLATED[page].flatMap((file) => {
    const theirs = flatten(readTexts(language, file, dir) ?? {});
    return [...flatten(readTexts(SOURCE, file, dir) ?? {}).keys()].filter((name) => !isTranslated(language, theirs.get(name))).map((name) => `${file}.${name}`);
  });
}

/** What Vite calls them. */
const FOUND = "\0locales:";
/** For Vite: `import home from "#locales/nb/home"` has the texts of that file, with English where one isn't translated. "#locales" fetches what an address that leads nowhere shows, because no page brings that along. */
export function textFiles(dir = LOCALES, languages: readonly Language[] = LANGUAGES) {
  return {
    name: "locales",
    enforce: "pre" as const,
    resolveId: (id: string) => (id === "#locales" || id.startsWith(PREFIX) ? FOUND + id.slice(PREFIX.length) : undefined),
    load(this: { addWatchFile(path: string): void }, id: string) {
      if (!id.startsWith(FOUND)) return undefined;
      const name = id.slice(FOUND.length);
      if (!name) return `export default { ${languages.map(({ code }) => `${JSON.stringify(code)}: () => import("${PREFIX}${code}")`).join(", ")} };`;
      const [language, file] = name.split("/") as [string, string?];
      const textsOf = (one: string) => {
        for (const l of new Set([language, SOURCE])) this.addWatchFile(pathOf(l, one, dir));
        return filledIn(language, one, dir);
      };
      return `export default ${written(file ? textsOf(file) : { frame: textsOf("frame"), missing: textsOf("missing") })};`;
    },
  };
}
