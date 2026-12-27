<script setup lang="ts">
import { SITE } from "#about";

const t = useTexts("pricing");
const { at } = useLanguage();
const testers = ref(4);
const price = (amount: number) => t("euros", { amount });
const SAME = ["findings", "themes", "customers", "api", "agents", "signIn"] as const;
const rows = (["server", "updates", "backups", "data", "key", "ai", "trouble"] as const).map((k) => ({ what: t(`who.rows.${k}.what`), own: t(`who.rows.${k}.own`), ours: t(`who.rows.${k}.ours`) }));
const questions = (["tester", "where", "hired", "out", "in", "paid", "licence"] as const).map((k) => ({ title: t(`questions.${k}.title`), text: t(`questions.${k}.text`) }));
usePage({ title: t("title"), description: t("description", { price: price(PRICES.tester) }), name: t("name") });
</script>

<template>
  <div>
    <section class="site-wide pb-12 pt-12 lg:pb-16 lg:pt-20">
      <h1 class="site-h1 max-w-[17ch]">{{ t("heading") }}</h1>
      <p class="mt-6 max-w-[58ch] text-lead text-ink-2">{{ t("lead") }}</p>
    </section>

    <section class="site-wide grid grid-cols-1 items-stretch pb-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:pb-28" :aria-label="t('ways')">
      <div class="rounded-2xl border border-line bg-panel p-6 shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] sm:p-9 lg:z-1 dark:shadow-none">
        <h2 class="site-h2">{{ t("hosted.title") }}</h2>
        <p class="mt-3 max-w-[46ch] text-body text-ink-2">{{ t("hosted.text") }}</p>
        <p class="mt-8 flex flex-wrap items-baseline gap-x-3" aria-live="polite">
          <span class="font-display text-[clamp(3rem,2rem+4vw,4.75rem)] font-extrabold leading-none tracking-[-0.05em] tabular-nums text-ink">{{ price(testers * PRICES.tester) }}</span>
          <span class="text-lead text-ink-2">{{ t("hosted.for", { count: testers }) }}</span>
        </p>
        <Slider v-model="testers" class="mt-7 max-w-md" :label="t('hosted.slider')" :min="PRICES.least" :max="30" :step="1" />
        <p class="mt-3 text-sm text-muted">{{ t("hosted.each", { price: price(PRICES.tester), least: PRICES.least }) }}</p>
        <div class="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
          <GoTo :to="writeTo(t('hosted.subject'))" variant="primary">{{ t("hosted.ask") }}</GoTo>
          <p class="text-sm text-ink-2">{{ t("hosted.trial") }}</p>
        </div>
      </div>
      <div class="flex flex-col items-start rounded-b-2xl border border-t-0 border-line px-6 pb-8 pt-9 sm:px-9 lg:my-8 lg:rounded-bl-none lg:rounded-tr-2xl lg:border-l-0 lg:border-t lg:pl-11">
        <h2 class="site-h2">{{ t("own.title") }}</h2>
        <p class="mt-3 text-body text-ink-2">{{ t("own.text") }}</p>
        <p class="mt-8 flex flex-wrap items-baseline gap-x-3"><span class="font-display text-[2.75rem] font-extrabold leading-none tracking-[-0.05em] text-ink">{{ t("own.free") }}</span><span class="text-body text-ink-2">{{ t("own.for") }}</span></p>
        <p class="mt-5 pb-8"><NuxtLink to="/self-host" class="site-link text-body">{{ t("own.how") }}</NuxtLink></p>
        <div class="mt-auto w-full border-t border-line pt-5">
          <h3 class="site-h3">{{ t("own.help") }}</h3>
          <p class="mt-1.5 text-body text-ink-2">{{ t("own.helpText", { price: price(PRICES.help) }) }} <a :href="writeTo(t('own.helpSubject'))" class="site-link">{{ t("own.write") }}</a></p>
        </div>
      </div>
      <div v-for="o in [{ name: 'plugin', to: '/plugins/custom' }, { name: 'template', to: '/custom-report-template' }] as const" :key="o.name" class="mt-10 grid gap-x-14 gap-y-2 first-of-type:mt-12 lg:col-span-2 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <h2 class="site-h3">{{ t(`${o.name}.title`) }}</h2>
        <p class="max-w-[62ch] text-body text-ink-2">{{ t(`${o.name}.text`, { price: price(PRICES[o.name]) }) }} <NuxtLink :to="o.to" class="site-link">{{ t(`${o.name}.link`) }}</NuxtLink></p>
      </div>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="same">
      <div class="site-wide grid grid-cols-1 gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <div>
          <h2 id="same" class="site-h2">{{ t("who.title") }}</h2>
          <p class="mt-4 max-w-[40ch] text-body text-ink-2">{{ t("who.text") }}</p>
          <ul class="mt-4 flex flex-col gap-2">
            <li v-for="s in SAME" :key="s" class="flex gap-3 text-body text-ink-2"><span class="mt-[0.6rem] size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />{{ t(`who.same.${s}`) }}</li>
          </ul>
        </div>
        <div>
          <table class="hidden w-full border-collapse text-left md:table">
            <thead>
              <tr class="border-b border-line-strong"><td class="w-[24%] py-3 pr-6" /><th scope="col" class="w-[36%] py-3 pr-6 text-body font-semibold text-ink">{{ t("who.own") }}</th><th scope="col" class="py-3 text-body font-semibold text-accent">{{ t("who.ours") }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="w in rows" :key="w.what" class="border-b border-line align-top">
                <th scope="row" class="py-3.5 pr-6 text-body font-semibold text-ink">{{ w.what }}</th><td class="py-3.5 pr-6 text-body text-ink-2">{{ w.own }}</td><td class="py-3.5 text-body text-ink">{{ w.ours }}</td>
              </tr>
            </tbody>
          </table>
          <div class="flex flex-col divide-y divide-line border-y border-line md:hidden">
            <div v-for="w in rows" :key="w.what" class="py-4">
              <h3 class="site-h3">{{ w.what }}</h3>
              <dl class="mt-1.5 flex flex-col gap-2"><div><dt class="text-sm text-muted">{{ t("who.own") }}</dt><dd class="text-body text-ink-2">{{ w.own }}</dd></div><div><dt class="text-sm font-semibold text-accent">{{ t("who.ours") }}</dt><dd class="text-body text-ink">{{ w.ours }}</dd></div></dl>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="asked">
      <h2 id="asked" class="site-h2">{{ t("asked") }}</h2>
      <FeatureList class="mt-10" :items="questions" />
      <p class="mt-10 text-body text-ink-2">
        <SiteText :text="t('written')">
          <template #terms="{ text }"><NuxtLink :to="at('/terms')" class="site-link">{{ text }}</NuxtLink></template>
          <template #data="{ text }"><NuxtLink :to="at('/data-processing')" class="site-link">{{ text }}</NuxtLink></template>
          <template #who="{ text }"><NuxtLink :to="at('/about')" class="site-link">{{ text }}</NuxtLink></template>
        </SiteText>
      </p>
    </section>

    <LazyClosingBand v-if="SITE.demo" hydrate-never :title="t('end.title')" :text="t('end.demo')">
      <GoTo :to="SITE.demo" variant="primary">{{ t("end.try") }}</GoTo>
      <GoTo to="/docs/demo">{{ t("end.own") }}</GoTo>
    </LazyClosingBand>
    <LazyClosingBand v-else hydrate-never :title="t('end.title')" :text="t('end.trail')">
      <GoTo :to="at('/#trail')" variant="primary">{{ t("end.follow") }}</GoTo>
      <GoTo to="/docs/demo">{{ t("end.own") }}</GoTo>
    </LazyClosingBand>
  </div>
</template>
