<script setup lang="ts">
import { COMPANY, SITE } from "#about";

const t = useTexts("about");
const frame = useTexts("frame");
const { at, own } = useLanguage();
const { people } = CONTRIBUTORS;
// As the papers wrote them, in Norwegian.
const NEWS = [
  { where: "Dagbladet", title: "Daniel (24) er hacker – avslørte dyster svindel", year: 2026, to: "https://www.dagbladet.no/nyheter/daniel-24-er-hacker-avslorte-dyster-svindel/85535518" },
  { where: "NRK", title: "810.000 bilete frå Ryde låg ope på nett", year: 2026, to: "https://www.nrk.no/artikkel/810000-bilete-fra-ryde-lag-ope-pa-nett-1534481" },
  { where: "TV 2 Play", title: "Norge bak fasaden", year: 2026, to: "https://play.tv2.no/serier/norge-bak-fasaden-j80caa2w" },
  { where: "NRK TV", title: "Golden vs. Zuckerberg", year: 2026, to: "https://tv.nrk.no/serie/golden-vs-zuckerberg" },
  { where: "kode24", title: "Daniel gjenoppliver NRKs Superia", year: 2026, to: "https://www.kode24.no/artikkel/daniel-gjenoppliver-nrks-superia/270023" },
];
const daniels = "https://danielchristensen.no";
/** Daniel's own website, which is in English and Norwegian, and the rest that is worth a visit. */
const DANIEL = own({
  en: { home: `${daniels}/en`, pentests: `${daniels}/en/pentest`, talks: `${daniels}/en/talks` },
  nb: { home: daniels, pentests: `${daniels}/pentest`, talks: `${daniels}/foredrag` },
});
const TIKTOK = "https://www.tiktok.com/@bobtheshoplifter";
const MORE = [{ name: "pentests", to: DANIEL.pentests }, { name: "talks", to: DANIEL.talks }, { name: "tiktok", to: TIKTOK }] as const;
const FACTS = [
  { what: t("company.name"), text: COMPANY.name, to: COMPANY.url },
  { what: "Org.nr.", text: `${COMPANY.number} MVA` },
  { what: t("company.register"), text: t("company.registerName") },
  ...(COMPANY.address ? [{ what: t("company.address"), text: COMPANY.address }] : []),
  { what: t("company.country"), text: frame("country") },
  { what: t("company.mail"), text: SITE.mail, to: writeTo(t("subject")) },
  { what: t("company.security"), text: t("company.how"), to: "/docs/security" },
];

usePage({
  title: t("title"),
  description: t("description"),
  name: t("name"),
  about: [definePerson({ name: "Daniel Christensen", jobTitle: t("job"), url: DANIEL.home, image: "/pictures/daniel.webp", sameAs: ["https://www.linkedin.com/in/-daniel-/", TIKTOK] })],
});
</script>

<template>
  <div>
    <section class="site-wide grid items-end gap-x-14 gap-y-10 pb-20 pt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:pb-28 lg:pt-20">
      <div class="self-center">
        <h1 class="site-h1 max-w-[15ch]">{{ t("heading") }}</h1>
        <p v-for="k in ['first', 'second'] as const" :key="k" class="mt-4 max-w-[54ch] text-lead text-ink-2 first-of-type:mt-6">{{ t(`lead.${k}`) }}</p>
        <div class="mt-8 flex flex-wrap gap-3">
          <GoTo :to="writeTo(t('subject'))" variant="primary">{{ t("write") }}</GoTo>
          <GoTo :to="DANIEL.home">danielchristensen.no</GoTo>
        </div>
      </div>
      <!-- Out on the shore of the app's home page. -->
      <figure class="portrait relative isolate mx-auto w-full max-w-md overflow-hidden rounded-2xl ring-1 ring-inset ring-line lg:max-w-none">
        <FjordLandscape class="absolute inset-0 -z-1 size-full" :tint="false" />
        <SizedImage src="/pictures/daniel.webp" :width="1035" :height="933" :dots="1035" sizes="(min-width: 64rem) 520px, 104vw" eager :alt="t('portrait')" fetchpriority="high" class="absolute bottom-0 left-1/2 w-[104%] max-w-none -translate-x-1/2" />
      </figure>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="more">
      <div class="site-wide grid gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <h2 id="more" class="site-h2 max-w-[14ch]">{{ t("rest.title") }}</h2>
        <div class="divide-y divide-line border-y border-line">
          <div v-for="m in MORE" :key="m.name" class="grid gap-x-10 gap-y-1 py-6 sm:grid-cols-[12rem_1fr]">
            <h3 class="site-h3">{{ t(`rest.${m.name}.title`) }}</h3>
            <div>
              <p class="max-w-[56ch] text-body text-ink-2">{{ t(`rest.${m.name}.text`) }}</p>
              <p class="mt-2"><NuxtLink :to="m.to" class="site-link text-body">{{ t(`rest.${m.name}.link`) }}</NuxtLink></p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-16 py-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:py-28">
      <div>
        <h2 class="site-h2">{{ t("news") }}</h2>
        <ul class="mt-6 divide-y divide-line border-y border-line">
          <li v-for="n in NEWS" :key="n.to">
            <a :href="n.to" class="group grid gap-x-6 py-3.5 text-body sm:grid-cols-[7rem_1fr_auto]">
              <span class="text-muted">{{ n.where }}</span>
              <span lang="no" class="text-ink group-hover:underline group-hover:underline-offset-3">{{ n.title }}</span>
              <span class="tabular-nums text-muted max-sm:hidden">{{ n.year }}</span>
            </a>
          </li>
        </ul>
      </div>
      <div>
        <h2 class="site-h2">{{ t("company.title") }}</h2>
        <dl class="mt-6 divide-y divide-line border-y border-line">
          <div v-for="f in FACTS" :key="f.what" class="grid grid-cols-[8.5rem_1fr] gap-x-6 py-3.5 text-body">
            <dt class="text-muted">{{ f.what }}</dt>
            <dd class="min-w-0 break-words text-ink"><NuxtLink v-if="f.to" :to="f.to" class="site-link">{{ f.text }}</NuxtLink><template v-else>{{ f.text }}</template></dd>
          </div>
        </dl>
        <p class="mt-5 text-body text-ink-2"><SiteText :text="t('company.agreements')"><template #link="{ text }"><NuxtLink :to="at('/pricing')" class="site-link">{{ text }}</NuxtLink></template></SiteText></p>
      </div>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="helped">
      <div class="site-wide grid items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:py-28">
        <div>
          <h2 id="helped" class="site-h2">{{ t(people.length === 1 ? "helped.alone.title" : "helped.several.title") }}</h2>
          <p class="mt-4 max-w-[50ch] text-body text-ink-2">{{ people.length === 1 ? t("helped.alone.text") : t("helped.several.text", { count: people.length }) }}</p>
          <p class="mt-4"><NuxtLink to="/contributors" class="site-link text-body">{{ t("helped.link") }}</NuxtLink></p>
        </div>
        <PeopleLine :people="people" class="w-full max-w-[34rem] lg:justify-self-end" />
      </div>
    </section>

    <LazyClosingBand hydrate-never class="mt-20 lg:mt-28" :title="t('end.title')" :text="t('end.text')">
      <GoTo to="/docs/security" variant="primary">{{ t("end.report") }}</GoTo>
      <GoTo to="/security">{{ t("end.how") }}</GoTo>
    </LazyClosingBand>
  </div>
</template>

<style scoped>
.portrait { aspect-ratio: 11 / 12; }
/* The wood goes on to the ground. Without it, the lake glitters between arm and body. */
.portrait::after { content: ""; position: absolute; inset: 66% 0 0; z-index: -1; background: linear-gradient(transparent, #303478 45%); }
.dark .portrait::after { background: linear-gradient(transparent, #171b46 45%); }
</style>
