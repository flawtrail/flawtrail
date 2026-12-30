<script setup lang="ts">
import { Icon, Kbd, Sheet, Tooltip } from "@flawtrail/ui";
import { onKeyStroke } from "@vueuse/core";

// The app frame: sidebar, page, palette. Pages that want the whole width
// (the report workspace, the theme designer) set `fullBleed` in their page
// meta; the sidebar then starts hidden there.

const route = useRoute();
const sidebarPref = useCookie<"open" | "closed">("sk-sidebar", { default: () => "open", sameSite: "lax" });
const mobileOpen = ref(false);
const fullBleed = computed(() => route.meta.fullBleed === true);
// What a page shows instead of the top bar comes and goes with it, in one step.
provide("full-bleed", fullBleed);
const sidebarOpen = computed(() => (fullBleed.value ? sidebarPref.value === "open" && route.meta.keepSidebar === true : sidebarPref.value === "open"));
const forced = useState<boolean | null>("sidebar-forced", () => null);
const visible = computed(() => forced.value ?? sidebarOpen.value);

watch(() => route.path, () => {
  mobileOpen.value = false;
  forced.value = null;
});

function toggle() {
  if (window.matchMedia("(max-width: 1023px)").matches) {
    mobileOpen.value = !mobileOpen.value;
    return;
  }
  if (fullBleed.value) forced.value = !visible.value;
  else sidebarPref.value = sidebarPref.value === "open" ? "closed" : "open";
}

const { open: paletteOpen } = usePalette();
const { me, can, isOwner, atCustomer } = useMe();
const { load: loadPlugins } = usePlugins();
// Here and not in the menu itself: a part of the page that waits on the server
// writes its pop-ups after those of the parts below it, and then the browser
// finds them in another order than it expects.
const { load: loadWaiting } = useWaiting();
onServerPrefetch(() => Promise.all([loadPlugins(), loadWaiting()]));
onMounted(() => loadPlugins());
const { title: appTitle, icon: appIcon } = useBrand();
const { dark, choose } = useAppearance();
const shortcuts = useState("shortcuts-open", () => false);
const singleKeys = useSingleKeys();
const area = computed(() => {
  const pages: Record<string, string> = {
    engagements: $t("app.menu.engagements"), findings: isOwner.value && !atCustomer.value ? $t("app.menu.myFindings") : $t("app.menu.findings"),
    inbox: can("inbox.triage") ? $t("app.menu.inbox") : $t("app.menu.myReports"), systems: $t("app.menu.systems"), inventory: $t("app.menu.inventory"), ask: route.path === "/ask" ? $t("app.menu.systems") : $t("app.menu.engagements"), customers: $t("app.menu.customers"), people: $t("app.menu.people"), retests: $t("app.menu.retests"), insights: $t("app.menu.insights"), activity: $t("app.menu.auditLog"),
    library: $t("app.menu.library"), settings: $t("app.menu.settings"), plugins: $t("app.menu.plugins"), requests: $t("app.menu.requests"),
  };
  return pages[route.path.split("/")[1] ?? ""] ?? $t("app.menu.home");
});
onKeyStroke((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !e.shiftKey && !e.altKey, (e) => {
  // In the editor with text selected, Mod+K is "link".
  const sel = window.getSelection();
  if (isWriting(e.target) && sel && !sel.isCollapsed && (e.target as HTMLElement).isContentEditable) return;
  e.preventDefault();
  paletteOpen.value = !paletteOpen.value;
});
onKeyStroke((e) => (e.ctrlKey || e.metaKey) && e.key === "\\", (e) => {
  e.preventDefault();
  toggle();
});
onMounted(() => window.addEventListener("sk:toggle-sidebar", toggle));
onBeforeUnmount(() => window.removeEventListener("sk:toggle-sidebar", toggle));
let gPending = 0;
onKeyStroke(true, async (e) => {
  if (!singleKeys.value || isWriting(e.target) || e.ctrlKey || e.metaKey || e.altKey || paletteOpen.value) return;
  if (e.key === "?") shortcuts.value = true;
  else if (e.key === "g") gPending = Date.now();
  else if (Date.now() - gPending < 1200) {
    const to = { h: "/", e: "/engagements", f: "/findings", n: "/inbox", r: "/retests", s: "/systems", a: "/inventory", i: "/insights", l: "/library/templates" }[e.key];
    gPending = 0;
    if (to) await navigateTo(to);
  }
});

// Where the page itself begins, past the menus.
const main = ref<HTMLElement | null>(null);
const toPage = () => (main.value?.querySelector<HTMLElement>(".sk-app-page") ?? main.value)?.focus({ preventScroll: true });
// What was pressed is often gone with the page it was on. The next Tab goes on from the
// new page then, and not from the top of the menu.
const nuxt = useNuxtApp();
onBeforeUnmount(nuxt.hook("page:finish", () => {
  if (!nuxt.isHydrating && (!document.activeElement || document.activeElement === document.body)) toPage();
}));
</script>

<template>
  <!-- Clipped, not hidden: a hidden box still scrolls when something inside it gets the focus. Relative, or
       what only screen readers get is measured from the window, and makes that scroll. -->
  <div class="relative flex h-dvh flex-col overflow-clip bg-bg">
    <a href="#page" class="fixed top-3 left-3 z-[95] rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink shadow-float not-focus:sr-only" @click.prevent="toPage">{{ $t("app.menu.skip") }}</a>
    <DemoBar v-if="me?.demo" />
    <div class="flex min-h-0 flex-1">
      <div
        class="hidden shrink-0 overflow-hidden bg-panel transition-[width,visibility] duration-200 ease-out lg:block"
        :class="visible ? 'w-[15rem]' : 'invisible w-0'"
        :inert="!visible"
      >
        <AppSidebar v-if="!fullBleed || visible" class="w-[15rem] border-r border-line" @collapse="toggle" />
      </div>

      <Sheet v-model:open="mobileOpen" side="left" :label="$t('app.menu.navigation')" width-class="w-[min(86vw,300px)]">
        <AppSidebar mobile @navigate="mobileOpen = false" @collapse="mobileOpen = false" />
      </Sheet>

      <div class="relative flex min-w-0 flex-1 flex-col">
        <header v-if="!fullBleed" class="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-panel px-3 sm:h-16 sm:gap-2 sm:px-6 xl:px-9">
          <button type="button" class="sk-icon-button -ml-1 lg:hidden" :aria-label="$t('app.menu.openMenu')" @click="mobileOpen = true">
            <Icon name="panel-left" :size="19" />
          </button>
          <Tooltip v-if="!visible" :content="$t('app.menu.show')" shortcut="Mod+\">
            <button type="button" class="sk-icon-button -ml-2 max-lg:hidden" :aria-label="$t('app.menu.show')" @click="toggle">
              <Icon name="panel-left" :size="18" />
            </button>
          </Tooltip>
          <NuxtLink to="/" class="hidden min-w-0 items-center gap-2 text-sm font-medium text-muted hover:text-ink sm:flex">
            <Icon name="building-2" :size="16" class="shrink-0" />
            <span class="truncate">{{ me?.org?.name || $t("app.menu.workspace") }}</span>
          </NuxtLink>
          <Icon name="chevron-right" :size="14" class="mx-0.5 hidden shrink-0 text-faint sm:inline" />
          <img :src="appIcon" class="mr-1 size-6 shrink-0 object-contain sm:hidden" alt="" />
          <span class="truncate font-display text-xl font-extrabold tracking-[-.05em] sm:hidden">{{ appTitle }}</span>
          <span class="hidden truncate text-base font-semibold tracking-tight sm:inline">{{ area }}</span>
          <button
            type="button"
            class="ml-auto flex h-10 shrink-0 items-center justify-center gap-2 rounded-md px-2.5 text-sm text-muted hover:border-line-strong hover:text-ink sm:mr-2 sm:h-9 sm:w-[14rem] sm:border sm:border-line sm:bg-bg xl:w-[18rem]"
            @click="paletteOpen = true"
          >
            <Icon name="search" :size="17" />
            <span class="min-w-0 flex-1 truncate text-left max-sm:sr-only">{{ $t("app.search.workspace") }}</span>
            <Kbd class="max-sm:hidden" shortcut="Mod+K" aria-hidden="true" />
          </button>
          <Tooltip :content="$t('app.shortcuts.title')" shortcut="?">
            <button type="button" class="sk-icon-button max-sm:hidden" :aria-label="$t('app.shortcuts.title')" @click="shortcuts = true">
              <Icon name="keyboard" :size="19" />
            </button>
          </Tooltip>
          <Tooltip :content="$t('app.menu.toggleDark')">
            <button type="button" class="sk-icon-button" :aria-label="$t('app.menu.toggleDark')" @click="choose(dark ? 'light' : 'dark')">
              <Icon name="moon" :size="18" class="dark:hidden" />
              <Icon name="sun" :size="18" class="hidden dark:block" />
            </button>
          </Tooltip>
        </header>
        <!-- For screen readers and spell checkers: a page nobody can translate yet is in English. -->
        <main id="page" ref="main" tabindex="-1" :lang="route.meta.inEnglish && appLanguage() !== 'en' ? 'en' : undefined" class="relative min-h-0 flex-1 overflow-clip outline-none">
          <slot />
        </main>
      </div>
    </div>

    <AppPalette />
    <ShortcutsDialog />
    <AboutDialog />
    <TimeAwayDialog />
    <SessionEnd v-if="me?.user" />
    <PluginConfirm />
    <RequestDialog />
    <AppPictureEditor />
  </div>
</template>
