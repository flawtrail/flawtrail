import { addTexts, SOURCE } from "@flawtrail/i18n";
import { sayWith } from "@flawtrail/i18n/say";
import { noteReportTexts } from "@flawtrail/renderer/texts";
import all from "#texts/all";
import { $t, appLocale, type PageTexts } from "~/utils/text";

for (const [language, areas] of Object.entries(all)) for (const [area, texts] of Object.entries(areas)) addTexts(language, area, texts);
sayWith({ say: $t, locale: appLocale });
noteReportTexts((language) => (tryUseNuxtApp() as { $texts?: PageTexts } | null)?.$texts?.reports.add(language));

declare module "#app" {
  interface NuxtPayload {
    texts?: { language: string; areas: string[]; reports: string[] };
  }
}

/** Draws the page in the language of whoever asked for it (server/utils/languages.ts), and tells the browser which texts it used. */
export default defineNuxtPlugin({
  name: "texts",
  enforce: "pre",
  async setup(nuxt) {
    const language = (await useRequestEvent()?.context.language?.()) ?? SOURCE;
    const texts: PageTexts = { language, areas: new Set(), reports: new Set() };
    useHead({ htmlAttrs: { lang: language } });
    nuxt.hook("app:rendered", () => {
      const areas = [...texts.areas].sort();
      const reports = [...texts.reports].filter((l) => l !== SOURCE);
      nuxt.payload.texts = { language, areas, reports };
      // The browser starts fetching them while it reads the page.
      for (const file of [...areas.map((a) => `${language}/${a}`), ...reports.map((l) => `${l}/reports`)]) nuxt.ssrContext?.modules?.add(`#texts/${file}`);
    });
    return { provide: { texts } };
  },
});
