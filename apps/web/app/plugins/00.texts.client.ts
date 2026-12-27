import { addTexts, SOURCE } from "@flawtrail/i18n";
import { needTexts, startTexts, textsReady } from "@flawtrail/i18n/browser";
import { sayWith } from "@flawtrail/i18n/say";
import { fetchReportTexts, reportTexts } from "@flawtrail/renderer/texts";
import load from "#texts/load";
import { $t, appLocale, startLanguage } from "~/utils/text";

const fetchTexts = async (language: string, area: string) => (await load[`${language}/${area}`]!()).default;

/** Fetches what the page used before the browser takes it over, so that both say the same. */
export default defineNuxtPlugin({
  name: "texts",
  enforce: "pre",
  async setup(nuxt) {
    const { language, areas, reports } = nuxt.payload.texts ?? { language: SOURCE, areas: [], reports: [] };
    startTexts(language, fetchTexts, startLanguage(language).arrived);
    sayWith({ say: $t, locale: appLocale });
    fetchReportTexts(async (l) => addTexts(l, "reports", await fetchTexts(l, "reports")));
    needTexts(...areas);
    await Promise.all([textsReady(), ...reports.map(reportTexts)]);
    // Another page is shown once its texts are here too.
    nuxt.hook("app:created", () => void nuxt.$router.beforeResolve(textsReady));
    // What the server refuses with comes with an English sentence, so only the others need these.
    if (language !== SOURCE) onNuxtReady(() => needTexts("errors"));
  },
});
