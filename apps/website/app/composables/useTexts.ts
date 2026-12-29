import { addTexts, hasTexts, localeOf, text, type Names, type TextKey, type Texts, type Values } from "@flawtrail/i18n";
import english from "#locales/en/frame";
import type accessibility from "../../locales/en/accessibility.json";
import type about from "../../locales/en/about.json";
import type film from "../../locales/en/film.json";
import type frame from "../../locales/en/frame.json";
import type home from "../../locales/en/home.json";
import type log from "../../locales/en/log.json";
import type missing from "../../locales/en/missing.json";
import type plugins from "../../locales/en/plugins.json";
import type pricing from "../../locales/en/pricing.json";
import type privacy from "../../locales/en/privacy.json";
import type themes from "../../locales/en/themes.json";
import { COMPANY, SITE } from "#about";

/** The files with the texts of the website, in locales/en. */
interface Files {
  accessibility: typeof accessibility;
  about: typeof about;
  film: typeof film;
  frame: typeof frame;
  home: typeof home;
  log: typeof log;
  missing: typeof missing;
  plugins: typeof plugins;
  pricing: typeof pricing;
  privacy: typeof privacy;
  themes: typeof themes;
}

/** Makes texts ready for useTexts. A page in several languages does it by itself (translated.ts); one in English only has `bringTexts("en", { log })`, with log from "#locales/en/log". */
export function bringTexts(language: string, files: { [F in keyof Files]?: Texts }) {
  for (const [file, texts] of Object.entries(files)) addTexts(language, `website/${file}`, texts);
}
// The frame is on every page, and most of those are in English.
bringTexts("en", { frame: english });

/** What any text can have in it. */
const NAMES = { site: SITE.name, company: COMPANY.name, licence: SITE.licence.name, mail: SITE.mail };

/** The texts of one file in the language of the page: `const t = useTexts("pricing")`, and then `t("hosted.title")`. */
export function useTexts<F extends keyof Files>(file: F) {
  const route = useRoute();
  const code = () => languageOf(route.path).code;
  // Without them the page would show their names. Better that it isn't built.
  if (import.meta.server && !hasTexts(code(), `website/${file}`)) throw new Error(`${route.path} shows texts of ${file}.json in ${code()} and didn't bring them: see TRANSLATED in app/utils/languages.ts, or bringTexts.`);
  return (name: Names<Files[F]>, values?: Values): string => text(code(), `website/${file}.${name}` as TextKey, { ...NAMES, ...values }, (n) => n.toLocaleString(localeOf(code())));
}
