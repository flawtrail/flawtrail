<script setup lang="ts">
import { SITE } from "#about";
import { FPS, FRAMES } from "#film";
import type { HomeText } from "#site/texts/home";

// The front page, in the language of its texts.
const { t } = defineProps<{ t: HomeText }>();
const film = useFilm();

usePage({
  title: t.title,
  description: t.description,
  about: [
    {
      "@type": "SoftwareApplication",
      name: SITE.name,
      description: t.description,
      applicationCategory: "SecurityApplication",
      operatingSystem: "Linux, Docker, Kubernetes",
      license: SITE.licence.url,
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      ...(SITE.url && { url: `${SITE.url}/`, image: `${SITE.url}/social.png` }),
    },
    questionsPage(t.questions),
    ...(SITE.url
      ? [{
          "@type": "VideoObject",
          name: `${SITE.name}: ${SITE.what.toLowerCase()}`,
          description: "One finding all the way: an agent finds it, a human verifies it, the team reports it, the owner fixes it and a tester confirms it.",
          thumbnailUrl: SITE.url + film.poster,
          contentUrl: SITE.url + film.src,
          duration: `PT${Math.floor(FRAMES / FPS)}S`,
          uploadDate: "2026-12-26",
        }]
      : []),
  ],
});
</script>

<template>
  <div>
    <section class="site-wide pb-14 pt-12 lg:pb-20 lg:pt-20">
      <h1 class="site-h1 max-w-[26ch] max-sm:text-[2.15rem]">{{ t.heading }}</h1>
      <div class="mt-6 flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <p class="max-w-[58ch] text-lead text-ink-2">{{ t.lead }}</p>
        <div class="flex flex-wrap gap-3">
          <GoTo v-if="SITE.demo" :to="SITE.demo" variant="primary">{{ t.demo }}</GoTo>
          <GoTo to="/self-host" :variant="SITE.demo ? 'secondary' : 'primary'">{{ t.run }}</GoTo>
          <GoTo :to="SITE.repository"><BrandLogo name="simple-icons:github" size="17" aria-hidden="true" />{{ t.source }}</GoTo>
        </div>
      </div>
    </section>

    <section class="site-wide" :aria-label="t.film">
      <LazyProductFilm hydrate-on-visible />
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 pt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:pt-36" aria-labelledby="trail">
      <div class="lg:sticky lg:top-28 lg:self-start">
        <h2 id="trail" class="site-h2">{{ t.trail.title }}</h2>
        <p v-for="p in t.trail.text" :key="p" class="mt-3 max-w-[46ch] text-body text-ink-2 first-of-type:mt-4">{{ p }}</p>
        <p class="mt-4"><NuxtLink to="/docs/agents" class="site-link text-body">{{ t.trail.link }}</NuxtLink></p>
      </div>
      <LazyFindingTrail hydrate-on-visible :t="t.trail" />
    </section>

    <section class="site-wide py-24 lg:py-36" aria-labelledby="report">
      <PaperThemes>
        <h2 id="report" class="site-h2">{{ t.report.title }}</h2>
        <p v-for="p in t.report.text" :key="p" class="mt-3 max-w-[52ch] text-body text-ink-2 first-of-type:mt-4">{{ p }}</p>
      </PaperThemes>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="sources">
      <div class="site-wide grid gap-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14 lg:py-28">
        <div>
          <h2 id="sources" class="site-h2">{{ t.sources.title }}</h2>
          <p class="mt-4 max-w-[46ch] text-body text-ink-2">{{ t.sources.text }}</p>
          <p class="mt-4"><NuxtLink to="/features" class="site-link text-body">{{ t.sources.link }}</NuxtLink></p>
        </div>
        <dl class="divide-y divide-line border-y border-line">
          <div v-for="s in t.sources.from" :key="s.title" class="grid gap-x-8 gap-y-1 py-4 sm:grid-cols-[11rem_1fr]">
            <dt class="text-body font-semibold text-ink">{{ s.title }}</dt>
            <dd class="text-body text-ink-2">{{ s.text }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="hosting">
      <h2 id="hosting" class="site-h2 max-w-[22ch]">{{ t.hosting.title }}</h2>
      <p class="mt-4 max-w-[62ch] text-body text-ink-2">{{ t.hosting.text }}</p>
      <FeatureList class="mt-10" :items="t.hosting.points" />
    </section>

    <section class="site-wide grid gap-8 pb-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14 lg:pb-32" aria-labelledby="questions">
      <h2 id="questions" class="site-h2">{{ t.asked }}</h2>
      <QuestionList :questions="t.questions" />
    </section>

    <LazyClosingBand hydrate-never :title="t.end.title" :text="t.end.text">
      <GoTo to="/self-host" variant="primary">{{ t.run }}</GoTo>
      <GoTo to="/why">{{ t.end.why }}</GoTo>
    </LazyClosingBand>
  </div>
</template>
