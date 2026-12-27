<script setup lang="ts">
import { SITE } from "#about";
import { FPS, FRAMES } from "#film";

const t = useTexts("home");
const film = useFilm();
const HOSTING = ["docker", "encrypted", "signIn", "own", "shutIn", "grafana"] as const;
const hosting = HOSTING.map((k) => ({ title: t(`hosting.points.${k}.title`), text: t(`hosting.points.${k}.text`) }));
const MORE = { customers: "/features/customers", move: "/docs/importing", languages: "/docs/translating" } as const;
const questions = (["what", "openSource", "ai", "customers", "consultants", "move", "languages", "ready"] as const).map((k) => ({
  ask: t(`questions.${k}.ask`),
  answer: t(`questions.${k}.answer`),
  ...(k in MORE && { more: { label: t(`questions.${k as keyof typeof MORE}.more`), to: MORE[k as keyof typeof MORE] } }),
}));

usePage({
  title: t("title"),
  description: t("description"),
  about: [
    {
      "@type": "SoftwareApplication",
      name: SITE.name,
      description: t("description"),
      applicationCategory: "SecurityApplication",
      operatingSystem: "Linux, Docker, Kubernetes",
      license: SITE.licence.url,
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      ...(SITE.url && { url: `${SITE.url}/`, image: `${SITE.url}/social.png` }),
    },
    questionsPage(questions),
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
      <h1 class="site-h1 max-w-[26ch] max-sm:text-[2.15rem]">{{ t("heading") }}</h1>
      <div class="mt-6 flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <p class="max-w-[58ch] text-lead text-ink-2">{{ t("lead") }}</p>
        <div class="flex flex-wrap gap-3">
          <GoTo v-if="SITE.demo" :to="SITE.demo" variant="primary">{{ t("demo") }}</GoTo>
          <GoTo to="/self-host" :variant="SITE.demo ? 'secondary' : 'primary'">{{ t("run") }}</GoTo>
          <GoTo :to="SITE.repository"><BrandLogo name="simple-icons:github" size="17" aria-hidden="true" />{{ t("source") }}</GoTo>
        </div>
      </div>
    </section>

    <section class="site-wide">
      <LazyProductFilm hydrate-on-visible />
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 pt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:pt-36" aria-labelledby="trail">
      <div class="lg:sticky lg:top-28 lg:self-start">
        <h2 id="trail" class="site-h2">{{ t("trail.title") }}</h2>
        <p v-for="k in ['first', 'second'] as const" :key="k" class="mt-3 max-w-[46ch] text-body text-ink-2 first-of-type:mt-4">{{ t(`trail.text.${k}`) }}</p>
        <p class="mt-4"><NuxtLink to="/docs/agents" class="site-link text-body">{{ t("trail.link") }}</NuxtLink></p>
      </div>
      <LazyFindingTrail hydrate-on-visible />
    </section>

    <section class="site-wide pt-24 lg:pt-36" aria-labelledby="around">
      <div class="flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
        <div>
          <h2 id="around" class="site-h2">{{ t("around.title") }}</h2>
          <p class="mt-4 max-w-[58ch] text-body text-ink-2">{{ t("around.text") }}</p>
        </div>
        <p><NuxtLink to="/features" class="site-link text-body">{{ t("around.link") }}</NuxtLink></p>
      </div>
      <LazyAskedAround hydrate-on-visible class="mt-10" />
    </section>

    <section class="site-wide py-24 lg:py-36" aria-labelledby="report">
      <PaperThemes>
        <h2 id="report" class="site-h2">{{ t("report.title") }}</h2>
        <p v-for="k in ['first', 'second'] as const" :key="k" class="mt-3 max-w-[52ch] text-body text-ink-2 first-of-type:mt-4">{{ t(`report.text.${k}`) }}</p>
      </PaperThemes>
    </section>

    <section class="site-wide pb-24 lg:pb-36" aria-labelledby="log">
      <div class="grid items-end gap-x-14 gap-y-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)]">
        <h2 id="log" class="site-h1">{{ t("log.title") }}</h2>
        <div>
          <p class="max-w-[58ch] text-body text-ink-2">{{ t("log.text") }}</p>
          <p class="mt-3"><NuxtLink to="/features/activity-log" class="site-link text-body">{{ t("log.link") }}</NuxtLink></p>
        </div>
      </div>
      <LazyWasThatYou hydrate-on-visible class="mt-12" />
    </section>

    <LazyHomePlugins hydrate-never />

    <section class="site-wide py-20 lg:py-28" aria-labelledby="hosting">
      <h2 id="hosting" class="site-h2 max-w-[22ch]">{{ t("hosting.title") }}</h2>
      <p class="mt-4 max-w-[62ch] text-body text-ink-2">{{ t("hosting.text") }}</p>
      <FeatureList class="mt-10" :items="hosting" />
    </section>

    <section class="site-wide grid gap-8 pb-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14 lg:pb-32" aria-labelledby="questions">
      <h2 id="questions" class="site-h2">{{ t("asked") }}</h2>
      <QuestionList :questions="questions" />
    </section>

    <LazyClosingBand hydrate-never :title="t('end.title')" :text="t('end.text')">
      <GoTo to="/self-host" variant="primary">{{ t("run") }}</GoTo>
      <GoTo to="/why">{{ t("end.why") }}</GoTo>
    </LazyClosingBand>
  </div>
</template>
