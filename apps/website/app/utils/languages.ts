// The languages of the website. A new one is a folder in locales and a line in LANGUAGES:
// its pages, the links to them, the choice of language and what search engines hear of
// them follow from that. docs/TRANSLATING.md says how.

/** The pages that can be in other languages than English, and the files with their texts. Those of the frame, frame.json, are on every page. */
export const TRANSLATED = {
  home: ["home", "film", "themes", "log", "plugins"],
  pricing: ["pricing"],
  about: ["about"],
  privacy: ["privacy"],
  accessibility: ["accessibility"],
} as const;
export type PageName = keyof typeof TRANSLATED;

export interface Language {
  /** The name of its folder: "nb", "pt-BR". */
  code: string;
  /** What it calls itself, short. */
  name: string;
  /** Its pages and their addresses, all of them under that of the front page. What isn't here is in English for its readers. */
  pages: { home: string } & { [page in PageName]?: string };
}
/** English comes first, and has every page. */
export const LANGUAGES: readonly [Language & { pages: Record<PageName, string> }, ...Language[]] = [
  { code: "en", name: "English", pages: { home: "/", pricing: "/pricing", about: "/about", privacy: "/privacy", accessibility: "/accessibility" } },
  { code: "nb", name: "Norsk", pages: { home: "/no", pricing: "/no/priser", about: "/no/om", privacy: "/no/personvern", accessibility: "/no/tilgjengelighet" } },
];

/** The language of an address: that of the front page it is under. */
export const languageOf = (path: string, languages: readonly Language[] = LANGUAGES): Language =>
  languages.slice(1).find(({ pages: { home } }) => path === home || path.startsWith(`${home}/`)) ?? languages[0]!;

/** The page at an address, in every language that has it. Nothing for a page that is only in English. */
export function versionsOf(path: string, languages: readonly Language[] = LANGUAGES): { language: Language; to: string }[] {
  const at = path.replace(/(.)\/$/, "$1");
  const page = (Object.keys(TRANSLATED) as PageName[]).find((name) => languages.some((l) => l.pages[name] === at));
  return page ? languages.flatMap((language) => (language.pages[page] ? [{ language, to: language.pages[page] }] : [])) : [];
}

/** Where a page is in a language, by its English address: "/pricing", "/#trail". One that isn't there stays in English. */
export function addressIn(language: Language, path: string, languages: readonly Language[] = LANGUAGES): string {
  const [page, part] = path.split("#") as [string, string?];
  const to = versionsOf(page, languages).find((v) => v.language === language)?.to ?? page;
  return part === undefined ? to : `${to}#${part}`;
}

/** The languages somebody can choose instead: the same page, or the front page where there is no such page. */
export function otherLanguages(path: string, languages: readonly Language[] = LANGUAGES): { code: string; name: string; to: string; same: boolean }[] {
  const [here, versions] = [languageOf(path, languages), versionsOf(path, languages)];
  return languages
    .filter((l) => l !== here)
    .map(({ code, name, pages }) => {
      const same = versions.find((v) => v.language.code === code);
      return { code, name, to: same?.to ?? pages.home, same: !!same };
    });
}

/** What search engines hear of the other versions of a page. Whoever wants none of the languages gets the first. */
export function alternatesOf(path: string, site: string, languages: readonly Language[] = LANGUAGES): { rel: "alternate"; hreflang: string; href: string }[] {
  const versions = versionsOf(path, languages);
  if (versions.length < 2) return [];
  return [...versions.map((v) => [v.language.code, v.to] as const), ["x-default", versions[0]!.to] as const].map(([hreflang, to]) => ({ rel: "alternate", hreflang, href: site + to }));
}
