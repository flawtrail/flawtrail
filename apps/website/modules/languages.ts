import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addTemplate, addTypeTemplate, addVitePlugin, defineNuxtModule } from "nuxt/kit";
import { LOCALES, pagesIn, textFiles, untranslated } from "../translated";

// The pages in every language of app/utils/languages.ts, from one file each in app/pages,
// and the texts they show. A page brings the texts of its own language along, so nobody
// fetches those of the others.
export default defineNuxtModule({
  meta: { name: "languages" },
  setup(_, nuxt) {
    addVitePlugin(textFiles());
    addTypeTemplate({
      filename: "types/locales.d.ts",
      getContents: () => `declare module "#locales" {
  const missing: Record<string, () => Promise<{ default: Record<"frame" | "missing", import("@flawtrail/i18n").Texts> }>>;
  export default missing;
}
declare module "#locales/*" {
  const texts: import("@flawtrail/i18n").Texts;
  export default texts;
}
`,
    });

    const pages = pagesIn(fileURLToPath(new URL("../app/pages", import.meta.url)));
    nuxt.hook("pages:extend", (all) => {
      for (const { language, page, path, content } of pages) {
        // Nuxt reads the file of a page right after this, so it is written here and not with the templates.
        const file = join(nuxt.options.buildDir, "languages", language, `${page}.vue`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
        const there = all.find((p) => p.path === path);
        if (there) there.file = file;
        else all.push({ name: `${page}-${language}`, path, file });
      }
    });

    // Every page fetches the one for an address that leads nowhere ahead, but not its texts in every language.
    nuxt.hook("build:manifest", (files) => {
      for (const file of Object.values(files)) file.dynamicImports = file.dynamicImports?.filter((path) => !path.includes("locales:"));
    });

    // `nuxt typecheck` reads this, and refuses a language that says it has a page and lacks some of its texts.
    const lacking = () => pages.map(({ language, page }) => ({ where: `${language}/${page}`, texts: untranslated(language, page) }));
    const list = addTemplate({
      filename: "languages/translated.ts",
      write: true,
      getContents: () => `// The pages in app/utils/languages.ts. If one lacks texts, translate them in\n// apps/website/locales, or take the page out of that language.\nexport const pages: Record<string, "translated"> = ${JSON.stringify(Object.fromEntries(lacking().map((l) => [l.where, l.texts.length ? `lacks ${l.texts.join(", ")}` : "translated"])), null, 2)};\n`,
    });
    nuxt.hook("prepare:types", ({ tsConfig }) => void (tsConfig.include ??= []).push(list.dst));
    nuxt.hook("build:before", () => {
      const all = lacking().flatMap(({ where, texts }) => texts.map((name) => `  ${where}: ${name}`));
      if (all.length && !nuxt.options.dev && !nuxt.options._prepare) throw new Error(`These texts aren't translated yet, in ${LOCALES}:\n${all.join("\n")}`);
    });
  },
});
