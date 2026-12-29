# The website

Finished pages (Nuxt), and a small server beside them for AI assistants. What the pages
show of the product is the product: the components come from `apps/web` and
`packages/ui`, filled with the one finding in `app/demo`.

The guides are the Markdown files of this repository (`docs/`, the README of every
plugin, the changelog), read with Nuxt Content. Write there, plain as GitHub shows
it: links between the files become links between the pages.

```sh
pnpm --filter @flawtrail/website dev        # http://localhost:3200
pnpm --filter @flawtrail/website build      # .output, and follows every link in it
pnpm --filter @flawtrail/website preview    # the finished website on http://localhost:3000
```

After a change to `content.ts`, delete `.data/content`: Nuxt Content keeps the guides
there as it read them last.

## Where it runs

`node .output/server/index.mjs` serves everything, on `PORT` and `HOST`. It needs nothing
but Node.js 24: no database and no secrets. Any place that serves files can host
`.output/public` instead. Then only `/mcp` is missing.

As an image, `docker build --target website .`. GitHub builds it when something in this folder
changed on `main`, with the guides of the newest version, and when a version is published. By hand,
under *Actions → Website → Run workflow*, the guides are as on `main` too. It is published
as `ghcr.io/flawtrail/flawtrail/website:latest`, for Intel, and runs with a read-only disk.

## For search engines and assistants

[Nuxt SEO](https://nuxtseo.com) makes the sitemap, `robots.txt`, the structured data and the
picture of each page for when somebody shares it (`app/components/OgImage`). What a page
says about itself is in its `usePage()`.

Every page is also there as Markdown (`/docs/operations.md`), `/llms.txt` lists them all, and
`/mcp` is an MCP server that finds and reads the guides:

```sh
claude mcp add --transport http flawtrail-docs https://flawtrail.com/mcp
```

`robots.txt` lets assistants use the pages for answers and for training. `contentSignal` in
`nuxt.config.ts` changes that.

The address, https://flawtrail.com, is in the sitemap, the canonical links and the
pictures of shared links. `SITE_URL` changes it, and `SITE_REPOSITORY` the address of the
code. For a preview, make `SITE_URL` empty
(`SITE_URL= pnpm --filter @flawtrail/website build`): every page then asks search
engines to stay away.

## Changing it

| To change | Where |
|---|---|
| The name, the description, the address of the code | `site.ts` |
| Who makes it, who customers make an agreement with, from when the terms hold, and the address of the demo | `site.ts` |
| What the terms, the privacy page and the data processing agreement say | `app/pages/{terms,data-processing}.vue`, and `locales/*/privacy.json`. Have a lawyer read a change |
| What the page about accessibility says | `locales/*/accessibility.json`. It says what was checked and when (the date is in `app/pages/accessibility.vue`), so check before you change it |
| What the front page, the prices, *About*, the privacy page, the film and the menus say | `locales/en`, and the same in the other languages. After a change in English, `pnpm i18n:sync` says what to look at in them |
| Which languages there are, and which pages are in them | `app/utils/languages.ts`. [How to add one](../../docs/TRANSLATING.md#the-website) |
| Which guides there are, in what order, and what they are called | `guides.ts` |
| Who is on `/sponsors` and in the picture of it that the README shows | `GITHUB_TOKEN=… node scripts/sponsors.ts` asks GitHub, and writes `sponsors.json` and the pictures: only those who chose to be seen, and the amounts as they are on GitHub Sponsors. GitHub does it too before it builds the image. Whose page it is, is in `site.ts`. The houses are drawn in `app/utils/evening.ts` |
| Who is on `/contributors` | `pnpm --filter @flawtrail/website contributors` asks GitHub, and writes `contributors.json` and the pictures. GitHub does it too before it builds the image. Which repositories count, and who is left out, is in `site.ts` |
| How many stars the button at the top says | `node scripts/stars.ts` asks GitHub, and writes `stars.json`. GitHub does it too, every morning and before each build |
| What costs money, and how much | `app/utils/prices.ts` |
| The finding on the front page | `app/demo/story.ts` |
| The pictures of the app and of reports | `pnpm --filter @flawtrail/website pictures`; what it needs is in `scripts/pictures.ts`. They are large. `SizedImage.vue` makes the sizes a page needs, as files, when the website is built ([Nuxt Image](https://image.nuxt.com)). Nothing is resized on the server, so it needs no room to keep them in |
| The pictures on the page of a plugin | The plugin's own `screenshots/`. Is there a sharper one of the same screen in `public/pictures/plugins`, that one: `… pictures plugins` takes them |
| The page for an address that leads nowhere | `locales/*/missing.json` and `app/components/MissingPage.vue` |
| The film, and the pictures `public/social.png` and `public/shore.webp` | [`apps/video`](../video/README.md) |

A page that is in several languages is one file in `app/pages`, with its texts from
`useTexts`. `modules/languages.ts` makes an address of it for each language that has it, and
gives it the texts of that language only.

`test/website.test.ts` holds what the pages say against the product: themes, scores, how
AI tools are connected, that every file in `docs/` has a page, and that the name of the
project is written in one place. The build fails when a link leads nowhere, or a page
isn't in the sitemap.

The website follows WCAG 2.2 at level AA. `e2e` tests what can be tested of that, in Chrome and on
the finished website: every page in light and dark, on a computer and on a phone, and what the
keyboard does. A new page is in it by itself; a new menu or dialog needs a line in
`e2e/accessibility.spec.ts`. GitHub runs it on every pull request, after the build.

```sh
pnpm --filter @flawtrail/website build
pnpm --filter @flawtrail/website test:e2e
```
