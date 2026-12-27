import { localeOf } from "@flawtrail/i18n";

/** The language of the page, which its address says. */
export function useLanguage() {
  const route = useRoute();
  const language = computed(() => languageOf(route.path));
  return {
    language,
    /** How it writes dates and numbers: "nb-NO". */
    locale: computed(() => localeOf(language.value.code)),
    /** Where a page is in this language, by its English address. */
    at: (path: string) => addressIn(language.value, path),
    /** Of something that others have in a few languages, such as their website: the one for this language, or the English one. */
    own: <T>(of: { en: T; [code: string]: T }): T => of[language.value.code] ?? of.en,
  };
}
