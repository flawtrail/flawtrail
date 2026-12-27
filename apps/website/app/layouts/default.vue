<script setup lang="ts">
import { Menu, Moon, Search, Sun, X } from "@lucide/vue";
import { COMPANY, SITE } from "#about";

const say = useSay();
/** Under the same address as in English, or the Norwegian one of the few pages that have one. */
const at = (path: string) => say(path, IN_NORWEGIAN[path] ?? path);
const PAGES = computed(() => [
  { to: "/features", label: say("Features", "Funksjoner") },
  { to: "/plugins", label: "Plugins" },
  { to: "/docs", label: say("Docs", "Guider") },
  { to: "/why", label: say(`Why ${SITE.name}`, "Hvorfor") },
  { to: "/self-host", label: say("Self-host", "Egen server") },
  { to: at("/pricing"), label: say("Pricing", "Priser") },
]);
const FOOTER = computed(() => [
  {
    title: say("Product", "Produktet"),
    links: [...PAGES.value.filter((p) => p.to !== "/docs"), { to: "/plugins/custom", label: say("Custom plugins", "Plugins på bestilling") }, { to: "/custom-report-template", label: say("Custom report template", "Rapportmal på bestilling") }, { to: "/bug-bounty", label: "Bug bounty" }, { to: "/security", label: say("Security", "Sikkerhet") }],
  },
  {
    title: say("Guides", "Guider"),
    links: [
      { to: "/docs/first-steps", label: say("First steps", "Kom i gang") },
      { to: "/docs/operations", label: say("Install and back up", "Installasjon og sikkerhetskopier") },
      { to: "/docs/kubernetes", label: "Kubernetes" },
      { to: "/docs/agents", label: say("Connect an AI agent", "Koble til en AI-agent") },
      { to: "/docs/plugin-development", label: say("Write a plugin", "Skriv en plugin") },
      { to: "/docs", label: say("All guides", "Alle guider") },
    ],
  },
  {
    title: say("Project", "Prosjektet"),
    links: [
      { to: at("/about"), label: say("Who makes it", "Hvem lager det") },
      { to: "/contributors", label: say("Contributors", "Bidragsytere") },
      { to: "/sponsors", label: say("Sponsors", "Sponsorer") },
      { to: SITE.repository, label: say("Source code", "Kildekode") },
      { to: "/changelog", label: say("Changelog", "Endringer") },
      { to: "/docs/contributing", label: say("Take part", "Bli med") },
      { to: "/docs/security", label: say("Report a vulnerability", "Meld fra om et hull") },
    ],
  },
]);
const LEGAL = computed(() => [
  { to: at("/privacy"), label: say("Privacy", "Personvern") },
  { to: "/terms", label: say("Terms", "Vilkår") },
  { to: "/data-processing", label: say("Data processing", "Databehandling") },
]);
const colorMode = useColorMode();
const flip = () => (colorMode.preference = colorMode.value === "dark" ? "light" : "dark");
const dot = useLogoDot();
const search = useSearch();

// The menu on a phone opens and closes without a script. Going to a page closes it too.
const menu = useTemplateRef("menu");
const large = useTemplateRef("large");
const route = useRoute();
/** The page in the other language, or the front page there. */
const twin = computed(() => twinOf(route.path));
const other = computed(() => ({ to: twin.value ?? say("/no", "/"), label: say("Norsk", "English"), lang: say("nb", "en") }));
watch(() => route.fullPath, () => menu.value?.hidePopover());
/** The page, or the one it is under. */
const here = (to: string) => route.path === to || route.path.startsWith(`${to}/`);
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <a href="#content" class="sr-only z-50 rounded-md bg-panel px-3 py-2 text-sm text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">{{ say("Skip to the content", "Hopp til innholdet") }}</a>
    <header class="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur-md">
      <div class="site-wide flex h-14 items-center gap-1 sm:h-16 lg:gap-6">
        <NuxtLink :to="at('/')" class="flex shrink-0 items-center gap-1.5 rounded-md" :aria-label="say(`${SITE.name}, front page`, `${SITE.name}, forsiden`)">
          <ProductMark :size="34" :dot="dot" drawn />
          <span class="font-display text-xl font-extrabold tracking-[-0.05em] text-ink">{{ SITE.name }}</span>
        </NuxtLink>
        <nav :aria-label="say('Pages', 'Sider')" class="hidden items-center gap-1 lg:flex">
          <NuxtLink v-for="p in PAGES" :key="p.to" :to="p.to" :class="['whitespace-nowrap rounded-md px-2 py-2 text-sm font-medium xl:px-3 hover:bg-hover hover:text-ink', here(p.to) ? 'text-ink underline decoration-accent decoration-2 underline-offset-8' : 'text-ink-2']">{{ p.label }}</NuxtLink>
        </nav>
        <span class="flex-1" />
        <SearchButton class="h-9 w-44 max-xl:hidden" />
        <GoTo :to="SITE.repository" size="sm" class="max-lg:hidden"><BrandLogo name="simple-icons:github" size="15" aria-hidden="true" />{{ say("Source code", "Kildekode") }}</GoTo>
        <NuxtLink v-if="twin" :to="twin" :lang="other.lang" :hreflang="other.lang" class="rounded-md px-2 py-2 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink max-lg:hidden">{{ other.label }}</NuxtLink>
        <button type="button" class="sk-icon-button xl:hidden" :aria-label="say('Search', 'Søk')" @click="search = true"><Search :size="19" aria-hidden="true" /></button>
        <button type="button" class="sk-icon-button" :aria-label="say('Switch between light and dark', 'Bytt mellom lyst og mørkt')" @click="flip">
          <Moon :size="17" class="dark:hidden" aria-hidden="true" /><Sun :size="17" class="hidden dark:block" aria-hidden="true" />
        </button>
        <button type="button" class="sk-icon-button lg:hidden" :aria-label="say('Menu', 'Meny')" popovertarget="menu"><Menu :size="20" aria-hidden="true" /></button>
      </div>
    </header>
    <div id="menu" ref="menu" popover class="site-menu">
      <div class="flex h-14 items-center justify-between sm:h-16">
        <p class="flex items-center gap-1.5 font-display text-xl font-extrabold tracking-[-0.05em] text-ink"><ProductMark :size="34" :dot="dot" />{{ SITE.name }}</p>
        <button type="button" class="sk-icon-button" :aria-label="say('Close the menu', 'Lukk menyen')" popovertarget="menu"><X :size="20" aria-hidden="true" /></button>
      </div>
      <nav :aria-label="say('Pages', 'Sider')" class="flex flex-col divide-y divide-line border-y border-line">
        <NuxtLink v-for="p in PAGES" :key="p.to" :to="p.to" :class="['py-3.5 text-lead font-semibold', here(p.to) ? 'text-accent' : 'text-ink']">{{ p.label }}</NuxtLink>
        <NuxtLink :to="SITE.repository" class="flex items-center gap-2.5 py-3.5 text-lead font-semibold text-ink"><BrandLogo name="simple-icons:github" size="19" aria-hidden="true" />{{ say("Source code", "Kildekode") }}</NuxtLink>
        <NuxtLink :to="other.to" :lang="other.lang" :hreflang="other.lang" class="py-3.5 text-lead font-semibold text-ink">{{ other.label }}</NuxtLink>
      </nav>
    </div>

    <main id="content" class="flex-1" @click="large?.open($event)"><slot /></main>

    <footer class="border-t border-line bg-panel">
      <div class="site-wide grid gap-10 py-12 sm:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div class="flex flex-col gap-3">
          <p class="font-display text-lg font-extrabold tracking-[-0.04em] text-ink">{{ SITE.name }}</p>
          <p class="max-w-[38ch] text-sm text-muted">{{ say(`${SITE.what}. Free software under the licence`, "Pentestrapporter med åpen kildekode. Fri programvare under lisensen") }} <a :href="SITE.licence.url" class="underline underline-offset-2 hover:text-ink">{{ SITE.licence.name }}</a>.</p>
          <p class="max-w-[38ch] text-sm text-muted">{{ say(`This website sets no cookies and follows nobody. It is made in ${COMPANY.country}.`, "Nettstedet setter ingen informasjonskapsler og følger ikke etter noen. Det er laget i Norge. Guidene, og sidene om funksjoner og plugins, er på engelsk.") }}</p>
          <NuxtLink :to="other.to" :lang="other.lang" :hreflang="other.lang" class="self-start text-sm text-muted underline underline-offset-2 hover:text-ink">{{ other.label }}</NuxtLink>
        </div>
        <nav v-for="group in FOOTER" :key="group.title" :aria-label="group.title" class="flex flex-col gap-2.5">
          <p class="text-sm font-semibold text-ink">{{ group.title }}</p>
          <NuxtLink v-for="l in group.links" :key="l.label" :to="l.to" class="flex items-center gap-1.5 self-start text-sm text-muted hover:text-ink hover:underline"><BrandLogo v-if="l.to === SITE.repository" name="simple-icons:github" size="14" aria-hidden="true" />{{ l.label }}</NuxtLink>
        </nav>
        <div class="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-t border-line pt-6 text-sm text-muted sm:col-span-4">
          <p>{{ COMPANY.name }}, Org.nr. {{ COMPANY.number }} MVA, {{ COMPANY.address || say(COMPANY.country, "Norge") }}</p>
          <nav :aria-label="say('Agreements', 'Avtaler')" class="flex flex-wrap gap-x-6 gap-y-2">
            <NuxtLink v-for="l in LEGAL" :key="l.to" :to="l.to" class="hover:text-ink hover:underline">{{ l.label }}</NuxtLink>
          </nav>
        </div>
      </div>
    </footer>
    <SiteSearch />
    <LargePicture ref="large" />
  </div>
</template>
