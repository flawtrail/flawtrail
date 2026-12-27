import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LANGUAGES, languageOf } from "../app/utils/languages.ts";
import { PAPER, PAPER_THEMES, SHEETS } from "../app/utils/paper.ts";
import { PICTURE_QUALITY, widthsOf } from "../app/utils/pictures.ts";
import { SITE } from "../site.ts";

// After the build: every link and picture on the finished pages leads somewhere,
// also the ones to a heading, and the ones to a file in the repository. Other links
// out of the website aren't followed. No page names a folder of the computer that built
// it. A page in another language says so, is where the list of languages has it, and shows
// words and not the names of its texts. The pictures of every report theme are there. And every
// page is in the sitemap, with a picture for when somebody shares it.

const out = fileURLToPath(new URL("../.output/public/", import.meta.url));
const pages = new Map(globSync("**/*.html", { cwd: out }).map((f) => [`/${f.replaceAll("\\", "/").replace(/(^|\/)index\.html$/, "")}`.replace(/(.)\/$/, "$1"), readFileSync(out + f, "utf8")]));
const ids = new Map([...pages].map(([path, html]) => [path, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
const isFile = (path: string) => existsSync(out + path) && statSync(out + path).isFile();

const root = fileURLToPath(new URL("../../../", import.meta.url));
const inRepository = `${SITE.repository}/blob/main/`;

const wrong = new Set<string>();
let looked = 0;
for (const [page, html] of pages) {
  // The one folder in such a path that CSS writes the same on every system.
  if (html.includes("node_modules")) wrong.add(`${page} has a path of this computer in it`);
  const language = /<html[^>]*\slang="([^"]*)"/.exec(html)?.[1];
  if (language !== languageOf(page).code) wrong.add(`${page} says that its language is ${language}`);
  // The code of a page isn't the page.
  const seen = html.replaceAll(/<script[\s\S]*?<\/script>/g, "");
  const sizes = [...seen.matchAll(/\ssrcset="([^"]*)"/g)].flatMap(([, all]) => all!.split(/,\s+/).map((one) => one.split(" ")[0]!));
  for (const raw of [...[...seen.matchAll(/\s(?:href|src)="([^"]*)"/g)].map((m) => m[1]!), ...sizes]) {
    const to = new URL(raw.replaceAll("&amp;", "&"), `http://here${page}`);
    if (to.href.startsWith(inRepository) && !existsSync(root + decodeURIComponent(to.pathname.slice(new URL(inRepository).pathname.length)))) wrong.add(`${page}: ${raw} isn't in the repository`);
    if (to.host !== "here" || !to.protocol.startsWith("http")) continue;
    looked++;
    const path = decodeURIComponent(to.pathname).replace(/(.)\/$/, "$1"), at = decodeURIComponent(to.hash.slice(1));
    if (!pages.has(path) && !isFile(path)) wrong.add(`${page}: ${raw} isn't there`);
    else if (at && pages.has(path) && !ids.get(path)!.has(at)) wrong.add(`${page}: ${raw} has no such heading`);
  }
}
// The report themes that somebody has to choose first are on no page as it was made (PaperThemes.vue).
for (const { key } of PAPER_THEMES)
  for (const sheet of SHEETS)
    for (const width of widthsOf(PAPER.width)) {
      const picture = `f_webp&q_${PICTURE_QUALITY}&w_${width}/pictures/paper-${key}-${sheet.key}.webp`;
      if (!globSync("_ipx/*/", { cwd: out }).some((dir) => isFile(`/${dir}/${picture}`))) wrong.add(`${picture} wasn't made`);
    }
for (const file of globSync("**/*.vue", { cwd: fileURLToPath(new URL("../app/pages/", import.meta.url)) })) {
  const path = `/${file.replaceAll("\\", "/").replace(/\.vue$/, "").replace(/(^|\/)index$/, "")}`;
  if (!path.includes("[") && !pages.has(path)) wrong.add(`${path} wasn't built. Does any page link to it?`);
}
for (const { code, pages: theirs } of LANGUAGES)
  for (const path of Object.values(theirs)) {
    if (!pages.has(path)) wrong.add(`${path} wasn't built, and app/utils/languages.ts has it in ${code}`);
    const words = pages.get(path)?.replaceAll(/<(script|style)[\s\S]*?<\/\1>/g, "").match(/\{\{\w+\}\}|<\/?(?:link|mail)>/)?.[0];
    if (words) wrong.add(`${path} shows ${words}`);
  }
if (SITE.url) {
  const sitemap = readFileSync(`${out}sitemap.xml`, "utf8");
  for (const [page, html] of pages) {
    if (page === "/404.html") continue;
    if (!sitemap.includes(`<loc>${SITE.url}${page}</loc>`)) wrong.add(`${page} isn't in the sitemap`);
    const picture = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    if (!picture?.startsWith(SITE.url) || !isFile(new URL(picture).pathname)) wrong.add(`${page} has no picture for when it is shared`);
  }
}
if (wrong.size) {
  console.error([...wrong].join("\n"));
  process.exit(1);
}
console.log(`${pages.size} pages, ${looked} links and pictures, all there.`);
