import { SITE } from "#about";
import type { Contributor } from "#site/utils/contributors";

interface Page {
  /** Without the name of the project, which is added. */
  title: string;
  description: string;
  /** What it is called in a list of pages, when that is shorter. */
  name?: string;
  /** What a link to it shows beside the words: a picture of the app, the icon of a plugin, or people standing on the logo. Otherwise the shore. */
  picture?: string;
  plugin?: string;
  people?: Contributor[];
  /** What it is under, for search engines. The front page is above everything. */
  under?: { name: string; path: string };
  /** What else search engines may know about it, as schema.org describes it. */
  about?: Record<string, unknown>[];
}

/** Nuxt SEO says that every page is in English. It says so with a low priority, but of these the last one counts, so this comes after it. */
export const usePageLanguage = (lang: string) => useHead({ htmlAttrs: { lang } }, { tagPriority: 1000 });

/** Everything a search engine, an assistant or a shared link shows of a page. Nuxt SEO adds the address and the languages. */
export function usePage({ title, description, name = title, picture = "", plugin = "", people = [], under, about = [] }: Page) {
  const path = useRoute().path.replace(/\/+$/, "") || "/";
  const url = SITE.url + path;
  const { language, locale } = useLanguage();
  const { code, pages } = language.value;
  useHead({
    title: `${title} | ${SITE.name}`,
    titleTemplate: "%s",
    link: SITE.url ? alternatesOf(path, SITE.url) : [],
  });
  usePageLanguage(code);
  useSeoMeta({ description, ogType: "website", ogLocale: locale.value.replaceAll("-", "_"), ogTitle: title, ogDescription: description, twitterCard: "summary_large_image" });
  useRobotsRule(SITE.url ? "index, follow, max-image-preview:large" : "noindex, nofollow");
  defineOgImage("Page.takumi", { title, says: description, picture, plugin, people: people.map((p) => ({ name: nameOf(p), picture: p.picture })), at: url.replace(/^https?:\/\//, "").replace(/\/$/, "") }, { alt: `${title}. ${description}` });
  // Only the server says it: nobody reads it in a browser.
  if (import.meta.server && SITE.url)
    useSchemaOrg([
      defineWebPage({ name: title, description, inLanguage: code }),
      ...(path === pages.home ? [] : [defineBreadcrumb({ itemListElement: [{ name: SITE.name, item: pages.home }, ...(under ? [{ name: under.name, item: under.path }] : []), { name, item: path }] })]),
      ...about,
    ]);
}
