import { queryCollection, queryCollectionSearchSections } from "@nuxt/content/server";
import type { SearchIndex } from "../../../app/utils/search";
import { GUIDES, pathOf } from "../../../guides";

/** Everything the search looks through. Fetched when somebody starts to search. */
export default defineEventHandler(async (event): Promise<SearchIndex> => {
  const plugins = await queryCollection(event, "plugins").select("path", "name", "says", "icon").all();
  const names = new Map([...GUIDES.flatMap((g) => g.guides.map((d) => [pathOf(d.file)!, d.label] as const)), ...plugins.map((p) => [p.path, p.name] as const)]);
  const texts = await Promise.all((["guides", "plugins"] as const).map((c) => queryCollectionSearchSections(event, c, { ignoredTags: ["pre"] })));
  return {
    plugins: plugins.map((p) => ({ to: p.path, name: p.name, says: p.says, icon: p.icon })),
    sections: texts.flat().flatMap((s) => {
      const guide = names.get(s.id.split("#")[0]!);
      // The changelog is news, and not where you look something up.
      return guide ? [{ to: s.id, title: s.title || guide, guide, text: s.content }] : [];
    }),
  };
});
