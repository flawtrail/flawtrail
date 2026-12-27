<script setup lang="ts">
import { SITE } from "#about";

const YOURSELF = ["Logo, colours, fonts and margins", "The cover, headers and footers", "How tables and headings look", "The whole layout, if somebody of you writes HTML and CSS"];
const MADE = ["A cover that is drawn from the findings, so it is new in every report", "A page for the management, in the words they use", "Findings laid out the way your customers read them", "Your own facts on each finding, such as a building and a floor", "A last page that your customer can show to theirs"];
const WAY = [
  { title: "You write to us", text: "With your name, and where we can see what you look like. An empty template, or one with made-up findings, helps us a lot. A real report doesn't, so please keep it." },
  { title: "You get a price, and a list of the pages", text: "Both before anything is drawn. If you say no, you owe nothing." },
  { title: "We draw it with you", text: "The cover first, then the rest. You see it on real pages with example findings, long titles and wide tables too, and say what should be different." },
  { title: "You add one file", text: "It goes in under Settings, and the next report can use it. The ones you have delivered stay as they were." },
];
const YOURS = [
  { title: "The file, and all that is in it", text: "Templates, styles, pictures and fonts, as far as their licences allow. Change it yourselves, or have somebody else do it." },
  { title: "No bill next month", text: "You pay once, and use it for as many reports and customers as you like." },
  { title: "PDF and Word", text: "Both come out of it. The PDF is as drawn. In Word the text, tables and colours come along, and the drawings where Word can show them." },
  { title: "In English and Norwegian", text: "The words of the template follow the language of the report. If you need another one, ask, and we say what it takes." },
  { title: "Only yours", text: "Nobody else gets it. If you would rather share it, we put it on the list for everybody, and often ask less." },
  { title: "It doesn't look as we agreed on?", text: "Then we put it right, and that costs you nothing." },
];
/** What we have drawn before. They come with the app. */
const BEFORE = [
  { key: "fathom-cover", alt: "A cover drawn as a sea chart, where the depth of a finding is how serious it is" },
  { key: "perimeter-way", alt: "A page that tells how the testers got in, as a corridor with a door for each step" },
  { key: "flawtrail-far", alt: "A page with how far each finding has come, as dots on a line from open to resolved" },
];

usePage({
  title: `A custom pentest report template, from ${euros(PRICES.template)}`,
  description: `We design your pentest report in your own look, from ${euros(PRICES.template)}, paid once: the cover, the findings and the pages your customers ask for. For ${SITE.name}, as PDF and Word.`,
  name: "Custom report template", under: { name: "Reports", path: "/features/reports" },
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[17ch]">A report that looks like you</h1>
      <p class="mt-6 max-w-[58ch] text-pretty text-lead text-ink-2">The report is what your customer keeps after the test, and shows to others. We design one for you, from {{ euros(PRICES.template) }}. Type your name to see where it could begin.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28" aria-label="Your name on three covers">
      <CoverIdeas />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="who">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="who" class="site-h2">What you can do yourself, and what we do</h2>
        <p class="mt-4 max-w-[60ch] text-body text-ink-2">Often a logo and a colour are enough. You set those in the designer, for free, and see the report change while you do. We are for what comes after that.</p>
        <div class="mt-10 grid gap-x-14 gap-y-10 md:grid-cols-2">
          <div v-for="side in [{ title: 'In the designer, for free', all: YOURSELF }, { title: 'Made for you', all: MADE }]" :key="side.title">
            <h3 class="site-h3">{{ side.title }}</h3>
            <ul class="mt-3 divide-y divide-line border-y border-line"><li v-for="t in side.all" :key="t" class="py-3.5 text-body text-ink-2">{{ t }}</li></ul>
          </div>
        </div>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="before">
      <h2 id="before" class="site-h2">Some that we have drawn</h2>
      <p class="mt-4 max-w-[60ch] text-body text-ink-2">Each is made of the findings in the report, so nobody has to draw anything when the next one is due. These come along with {{ SITE.name }}. <NuxtLink to="/features/reports" class="site-link">See all of them</NuxtLink></p>
      <ul class="mt-10 grid gap-5 sm:grid-cols-3 lg:gap-8">
        <li v-for="p in BEFORE" :key="p.key">
          <button type="button" data-enlarge :aria-label="`Show it large: ${p.alt}`" class="block w-full cursor-zoom-in overflow-hidden rounded-sm bg-white shadow-[0_2px_4px_rgb(21_27_60/0.08),0_30px_60px_-30px_rgb(21_27_60/0.45)] ring-1 ring-black/10"><SizedImage :src="`/pictures/paper-${p.key}.webp`" :alt="p.alt" v-bind="PAPER" :dots="PAPER.width" sizes="(min-width: 72rem) 364px, (min-width: 40rem) 31vw, 92vw" class="block h-auto w-full" /></button>
        </li>
      </ul>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="way">
      <div class="site-wide grid gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <h2 id="way" class="site-h2">From your name to a file you add</h2>
        <StepTrail :steps="WAY" />
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="yours">
      <h2 id="yours" class="site-h2">Afterwards it is yours</h2>
      <FeatureList class="mt-10" :items="YOURS" />
    </section>

    <LazyClosingBand hydrate-never title="Rather make it yourself?" text="Start from one of ours in the designer, or write the pages as templates and CSS. Both are free, and the guides show how.">
      <GoTo to="/docs/themes" variant="primary">Use and share themes</GoTo>
      <GoTo to="/docs/theme-code">Write one as code</GoTo>
    </LazyClosingBand>
  </div>
</template>
