<script setup lang="ts">
import { Menu, Moon, Search, Sun, X } from "@lucide/vue";
import { COMPANY, SITE } from "#about";

const t = useTexts("frame");
const { at } = useLanguage();
/** A page by its English address, in this language if it is in it. */
const to = (path: string, name: Parameters<typeof t>[0]) => ({ to: at(path), label: t(name) });
const PAGES = computed(() => [
  to("/features", "links.features"),
  to("/plugins", "links.plugins"),
  to("/docs", "links.docs"),
  to("/why", "links.why"),
  to("/self-host", "links.selfHost"),
  to("/pricing", "links.pricing"),
]);
const FOOTER = computed(() => [
  {
    title: t("footer.product"),
    links: [...PAGES.value.filter((p) => p.to !== "/docs"), to("/plugins/custom", "links.customPlugins"), to("/custom-report-template", "links.customReport"), to("/bug-bounty", "links.bounty"), to("/vdp", "links.vdp"), to("/security", "links.security")],
  },
  {
    title: t("footer.guides"),
    links: [
      to("/docs/first-steps", "links.firstSteps"),
      to("/docs/operations", "links.install"),
      { to: "/docs/kubernetes", label: "Kubernetes" },
      to("/docs/agents", "links.agents"),
      to("/docs/plugin-development", "links.writePlugin"),
      to("/docs", "links.guides"),
    ],
  },
  {
    title: t("footer.project"),
    links: [
      to("/about", "links.about"),
      to("/contributors", "links.contributors"),
      to("/sponsors", "links.sponsors"),
      { to: SITE.repository, label: t("links.source") },
      to("/changelog", "links.changelog"),
      to("/docs/contributing", "links.takePart"),
      to("/docs/security", "links.vulnerability"),
    ],
  },
]);
const LEGAL = computed(() => [to("/privacy", "links.privacy"), to("/terms", "links.terms"), to("/data-processing", "links.data"), to("/accessibility", "links.accessibility")]);
const colorMode = useColorMode();
const flip = () => (colorMode.preference = colorMode.value === "dark" ? "light" : "dark");
const dot = useLogoDot();
const search = useSearch();

// The menu on a phone opens and closes without a script. Going to a page closes it too.
const menu = useTemplateRef("menu");
const large = useTemplateRef("large");
const route = useRoute();
const others = computed(() => otherLanguages(route.path));
watch(() => route.fullPath, () => menu.value?.hidePopover());
/** The menu covers the page. Whoever goes on with the keyboard after its last link is on the page again, so it closes. */
const left = (e: FocusEvent) => e.relatedTarget && !menu.value?.contains(e.relatedTarget as Node) && menu.value?.hidePopover();
/** The link that was followed is gone with its page. The keyboard goes on from where the next one is read. */
const main = useTemplateRef("main");
watch(() => route.path, () => {
  if (document.activeElement !== document.body) return;
  const start = (route.hash && document.getElementById(decodeURIComponent(route.hash.slice(1)))) || main.value;
  if (!start) return;
  start.tabIndex = -1;
  start.focus({ preventScroll: true });
}, { flush: "post" });
/** The page, or the one it is under. */
const here = (to: string) => route.path === to || route.path.startsWith(`${to}/`);
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <a href="#content" class="sr-only z-50 rounded-md bg-panel px-3 py-2 text-sm text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">{{ t("skip") }}</a>
    <header class="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur-md">
      <div class="site-wide flex h-14 items-center gap-1 sm:h-16 lg:gap-5">
        <NuxtLink :to="at('/')" class="flex shrink-0 items-center gap-1.5 rounded-md" :aria-label="t('front')">
          <ProductMark :size="34" :dot="dot" drawn />
          <span class="font-display text-xl font-extrabold tracking-[-0.05em] text-ink">{{ SITE.name }}</span>
        </NuxtLink>
        <nav :aria-label="t('pages')" class="hidden flex-wrap items-center gap-x-1 lg:flex">
          <NuxtLink v-for="p in PAGES" :key="p.to" :to="p.to" :class="['whitespace-nowrap rounded-md px-2 py-2 text-sm font-medium hover:bg-hover hover:text-ink', here(p.to) ? 'text-ink underline decoration-accent decoration-2 underline-offset-8' : 'text-ink-2']">{{ p.label }}</NuxtLink>
        </nav>
        <span class="flex-1" />
        <SearchButton class="h-9 min-w-40 shrink-0 max-xl:hidden" />
        <StarButton class="max-lg:hidden" />
        <LanguageMenu />
        <button type="button" class="sk-icon-button xl:hidden" :aria-label="t('search')" @click="search = true"><Search :size="19" aria-hidden="true" /></button>
        <button type="button" class="sk-icon-button" :aria-label="t('mode')" @click="flip">
          <Moon :size="17" class="dark:hidden" aria-hidden="true" /><Sun :size="17" class="hidden dark:block" aria-hidden="true" />
        </button>
        <button type="button" class="sk-icon-button lg:hidden" :aria-label="t('menu')" popovertarget="menu"><Menu :size="20" aria-hidden="true" /></button>
      </div>
    </header>
    <div id="menu" ref="menu" popover role="dialog" :aria-label="t('menu')" class="site-menu" @focusout="left">
      <div class="flex h-14 items-center justify-between sm:h-16">
        <p class="flex items-center gap-1.5 font-display text-xl font-extrabold tracking-[-0.05em] text-ink"><ProductMark :size="34" :dot="dot" />{{ SITE.name }}</p>
        <button type="button" class="sk-icon-button" :aria-label="t('closeMenu')" popovertarget="menu" autofocus><X :size="20" aria-hidden="true" /></button>
      </div>
      <nav :aria-label="t('pages')" class="flex flex-col divide-y divide-line border-y border-line">
        <NuxtLink v-for="p in PAGES" :key="p.to" :to="p.to" :class="['py-3.5 text-lead font-semibold', here(p.to) ? 'text-accent' : 'text-ink']">{{ p.label }}</NuxtLink>
        <NuxtLink :to="SITE.repository" class="flex items-center gap-2.5 py-3.5 text-lead font-semibold text-ink"><BrandLogo name="simple-icons:github" size="19" aria-hidden="true" />{{ t("star.menu") }}<StarCount class="ml-auto text-sm" /></NuxtLink>
        <NuxtLink v-for="l in others" :key="l.code" :to="l.to" :lang="l.code" :hreflang="l.code" class="py-3.5 text-lead font-semibold text-ink">{{ l.name }}</NuxtLink>
      </nav>
    </div>

    <main id="content" ref="main" tabindex="-1" class="flex-1 outline-none" @click="large?.open($event)"><slot /></main>

    <footer class="border-t border-line bg-panel">
      <div class="site-wide grid gap-10 py-12 sm:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div class="flex flex-col gap-3">
          <p class="font-display text-lg font-extrabold tracking-[-0.04em] text-ink">{{ SITE.name }}</p>
          <p class="max-w-[38ch] text-sm text-muted"><SiteText :text="t('footer.licence')"><template #link="{ text }"><a :href="SITE.licence.url" class="underline underline-offset-2 hover:text-ink">{{ text }}</a></template></SiteText></p>
          <p class="max-w-[38ch] text-sm text-muted">{{ t("footer.cookies") }}</p>
          <div class="flex flex-wrap gap-x-5 gap-y-2">
            <NuxtLink v-for="l in others" :key="l.code" :to="l.to" :lang="l.code" :hreflang="l.code" class="text-sm text-muted underline underline-offset-2 hover:text-ink">{{ l.name }}</NuxtLink>
          </div>
        </div>
        <nav v-for="group in FOOTER" :key="group.title" :aria-label="group.title" class="flex flex-col gap-2.5">
          <p class="text-sm font-semibold text-ink">{{ group.title }}</p>
          <NuxtLink v-for="l in group.links" :key="l.label" :to="l.to" class="flex items-center gap-1.5 self-start text-sm text-muted hover:text-ink hover:underline"><BrandLogo v-if="l.to === SITE.repository" name="simple-icons:github" size="14" aria-hidden="true" />{{ l.label }}</NuxtLink>
        </nav>
        <div class="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-t border-line pt-6 text-sm text-muted sm:col-span-4">
          <p>{{ COMPANY.name }}, Org.nr. {{ COMPANY.number }} MVA, {{ COMPANY.address }}, {{ t("country") }}</p>
          <nav :aria-label="t('footer.agreements')" class="flex flex-wrap gap-x-6 gap-y-2">
            <NuxtLink v-for="l in LEGAL" :key="l.to" :to="l.to" class="hover:text-ink hover:underline">{{ l.label }}</NuxtLink>
          </nav>
        </div>
      </div>
    </footer>
    <SiteSearch />
    <LargePicture ref="large" />
  </div>
</template>
