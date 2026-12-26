import type { SearchIndex } from "../../app/utils/search";

// The finished pages, as server/mcp reads them: from the files beside the server, which
// never change while it runs.

export interface PageLine {
  path: string;
  title: string;
  says: string;
}

/** Asked for once. What failed is asked for again. */
const once = <T>(get: () => Promise<T>) => {
  let kept: Promise<T> | undefined;
  return () => (kept ??= get().catch((e) => ((kept = undefined), Promise.reject(e))));
};
export const searchIndex = once(() => $fetch<SearchIndex>("/docs/search.json"));

/** The pages of /llms.txt, which has a line for each: "- [Title](address): what is on it". */
export const pageList = once(async () => {
  const text = await $fetch<string>("/llms.txt", { responseType: "text" });
  const pages = text.slice(text.indexOf("\n## Pages"));
  return [...pages.matchAll(/^- \[(.+?)(?: \| [^|\]]+)?\]\((\S+?)\)(?:: (.*))?$/gm)].map(([, title, to, says]): PageLine => ({ path: pathIn(to!), title: title!, says: says ?? "" }));
});
export const readPage = (path: string) => $fetch<string>(`${path === "/" ? "/index" : path}.md`, { responseType: "text" });

export const addressOf = (path: string) => useRuntimeConfig().address + path;

/** The path of a page, also when somebody gives the whole address or that of its Markdown. */
export const pathIn = (said: string) => said.trim().replace(/^https?:\/\/[^/]+/, "").replace(/[#?].*$/, "").replace(/(\/index)?\.md$/, "").replace(/(.)\/$/, "$1") || "/";
