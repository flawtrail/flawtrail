<script setup lang="ts">
import { SITE } from "#about";
import themes from "#locales/en/themes";

bringTexts("en", { themes });
const DELIVERED = [
  { title: "Versions that stay", text: "A delivered report keeps its number, its theme and its PDF, whatever happens to the findings afterwards." },
  { title: "Only what is ready", text: "A finding still in review is left out, and you are told before you deliver." },
  { title: "Printed as you see it", text: "The preview is laid out on real pages by the same code that makes the PDF." },
];
const ALSO = [
  { title: "A Word file", text: "Somebody always asks for one. It has real headings, tables and charts, a table of contents and your theme's colours, so they can go on working in it. Page breaks can move a little." },
  { title: "A letter to show around", text: "Your customer's customers ask whether there was a test. The letter says what was tested, when, and how much is fixed, without a word about any finding. You turn it on if you want it." },
  { title: "Markdown", text: "The findings of an engagement leave with their pictures, in one ZIP. That is enough for a wiki, a Git repository or an archive." },
];
/** Themes shown with three pages each, or three of them with one. */
const DRAWN = [
  {
    of: "flawtrail",
    title: "See what has been fixed",
    text: [
      `In the ${SITE.name} theme the cover is our logo, and every finding is a dot on it. It is red when the finding is open, amber while somebody fixes it, and green when the fix has been tested.`,
      "Print the report again after the retest and the cover has changed too. The page after it says how far each finding has come, and every finding ends with where it is now.",
    ],
    sheets: [
      { key: "retested", alt: "A cover with the logo as large as the page: its dot is green with a tick, two smaller dots on it are amber and one is grey" },
      { key: "far", alt: "How far each finding has come: four findings, each with a dot on a line from open to resolved. One is resolved, two are being fixed, and the risk of one is accepted" },
      { key: "fixed", alt: "The end of a finding: a line in the margin goes from the recommendation to a green dot that says fixed, with when it was retested and by whom" },
    ],
  },
  {
    of: "fathom",
    title: "How far code goes",
    text: [
      "Fathom is a sea chart, and every number on its cover is a finding: the deeper it lies, the more serious it is. An attack path is a course through the findings it needs, to where they lead together.",
      "The next page shows the same water from the side, and every finding says in words what its score is made of. Nobody draws any of this. The templates read the findings, so it is right again in every report.",
    ],
    sheets: [
      { key: "cover", alt: "A cover drawn as a sea chart: four findings with their scores as depths, and an attack path as a dashed line through two of them to the deepest water" },
      { key: "glance", alt: "At a glance: four findings hang at the depth of their severity, the attack path goes on below them to critical, and under it the list of what to fix first" },
      { key: "finding", alt: "A finding: a gauge with the score 6.5, what an attack takes and what it harms in words, then description, impact, steps and evidence" },
    ],
  },
  {
    of: "perimeter",
    title: "For a firm that tests others",
    text: [
      "Perimeter draws the test as a floor plan. The rooms are named by who belongs in them, a finding is a door left open, and the line is the way in. A customer sees on the cover how far you got.",
      "The page after it tells that way step by step. The last page is a statement they can show to their own customers: what was tested, when, and how much is fixed, without a word about where the flaws are.",
    ],
    sheets: [
      { key: "cover", alt: "A yellow cover with a floor plan: a line comes in through finding 2 to where users belong, and through finding 1 to where only administrators do. The innermost room is for nobody" },
      { key: "way", alt: "How we got in: a corridor with a door for each step and what was reached behind the last, and under it the doors to close first, with who can use each" },
      { key: "statement", alt: "Statement about a security test: who tested what for whom and when, how many findings there were of each severity, and a line to sign on" },
    ],
  },
  {
    of: "your-brand",
    title: "A name and a colour are enough",
    text: [
      "Stripes, Monogram and Mosaic are for any brand. You choose one colour, light or dark, and everything else in the report follows from it, also what can be read on it.",
      "Stripes has a stripe for each finding, as wide as it is serious, and cuts it short when it is fixed. Monogram needs nothing but your initial. Mosaic writes your name in squares, with a dot for each finding after it.",
    ],
    sheets: [
      { key: "stripes-retested", alt: "A cover with stripes from edge to edge in the brand's colour, one for each finding: those that are fixed are cut short" },
      { key: "monogram-cover", alt: "A cover in one colour with the first letter of the company as large as the page, in a lighter shade of it" },
      { key: "mosaic-retested", alt: "A cover divided into squares: one letter of the company's name in each, and after them a dot for each finding, larger the more serious it is. A ring is one that is fixed" },
    ],
  },
];

usePage({
  title: "Pentest reports as PDF and Word, in your own theme",
  description: "The report is made of the findings that passed review. Write the summary, see real pages beside the text, and deliver a frozen, numbered report as PDF or Word. Themes go from a colour to full templates and CSS.",
  name: "Reports", under: { name: "Features", path: "/features" }, picture: "report",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">Deliver a report you didn't have to format</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">The findings are in it already. The team writes the summary and the scope, sees the finished pages beside the text, and delivers.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="report" alt="The report workspace: a list of sections, the text being written, and the printed page beside it" />
      <FeatureList first class="mt-12" :items="DELIVERED" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="looks">
      <div class="site-wide py-20 lg:py-28">
        <PaperThemes first="assurance">
          <h2 id="looks" class="site-h2">One report, in the look you choose</h2>
          <p class="mt-4 max-w-[52ch] text-body text-ink-2">These themes come along. The text is the same in all of them, so you can change your mind the day before you deliver. The words around it are in English or Norwegian, as you choose for each engagement.</p>
        </PaperThemes>
      </div>
    </section>

    <section class="site-wide grid items-center gap-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14 lg:py-28">
      <div>
        <h2 class="site-h2">From a colour to code</h2>
        <p class="mt-4 text-body text-ink-2">Set the logo, colours, fonts, cover and tables in the designer and watch the report change. Or describe what you want, or write the whole layout as templates and CSS.</p>
        <p class="mt-3 text-body text-ink-2">A theme is a file, so you can keep it, share it, or use one that others made. It can ask for more on each finding too, such as the floor in a test of a building.</p>
        <p class="mt-4 flex flex-col items-start gap-1"><NuxtLink to="/docs/themes" class="site-link text-body">Use and share themes</NuxtLink><NuxtLink to="/docs/theme-code" class="site-link text-body">Write one as code</NuxtLink></p>
        <p class="mt-6 text-body text-ink-2">Or leave it to us. We design one for you, from {{ euros(PRICES.template) }}, paid once.</p>
        <p class="mt-2"><NuxtLink to="/custom-report-template" class="site-link text-body">Custom report template</NuxtLink></p>
      </div>
      <LazyAppPicture hydrate-never name="theme" alt="The theme designer: settings for company name and logo to the left, the report's cover to the right" />
    </section>

    <div class="border-y border-line bg-panel">
      <div class="site-wide space-y-20 py-20 lg:space-y-28 lg:py-28">
        <section v-for="d in DRAWN" :key="d.of" :aria-labelledby="d.of">
          <h2 :id="d.of" class="site-h2">{{ d.title }}</h2>
          <div class="mt-4 grid gap-x-14 gap-y-3 md:grid-cols-2">
            <p v-for="t in d.text" :key="t" class="max-w-[56ch] text-body text-ink-2">{{ t }}</p>
          </div>
          <ul class="mt-10 grid gap-5 sm:grid-cols-3 lg:gap-8">
            <li v-for="p in d.sheets" :key="p.key">
              <button type="button" data-enlarge :aria-label="`Show it large: ${p.alt}`" class="block w-full cursor-zoom-in overflow-hidden rounded-sm bg-white shadow-[0_2px_4px_rgb(21_27_60/0.08),0_30px_60px_-30px_rgb(21_27_60/0.45)] ring-1 ring-black/10"><SizedImage :src="`/pictures/paper-${p.key.includes('-') ? p.key : `${d.of}-${p.key}`}.webp`" :alt="p.alt" v-bind="PAPER" :dots="PAPER.width" sizes="(min-width: 72rem) 364px, (min-width: 40rem) 31vw, 92vw" class="block h-auto w-full" /></button>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <section class="site-wide py-20 lg:py-28">
      <h2 class="site-h2">Not only a PDF</h2>
      <FeatureList class="mt-8" :items="ALSO" />
      <p class="mt-8 flex flex-wrap gap-x-8 gap-y-2"><NuxtLink to="/docs/markdown-findings" class="site-link text-body">Findings as Markdown</NuxtLink><NuxtLink to="/features/report-security" class="site-link text-body">A password on the PDF, or a link</NuxtLink></p>
    </section>
    <FeatureNext />
  </div>
</template>
