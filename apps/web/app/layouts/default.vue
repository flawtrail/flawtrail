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
const area = computed(() => {
  const pages: Record<string, string> = {
    engagements: "Engagements", findings: isOwner.value && !atCustomer.value ? "My findings" : "Findings",
    inbox: can("inbox.triage") ? "Inbox" : "My reports", systems: "Systems", ask: route.path === "/ask" ? "Systems" : "Engagements", customers: "Customers", people: "People", retests: "Retests", insights: "Insights", activity: "Audit log",
    library: "Library", settings: "Settings", plugins: "Plugins", requests: "Requests",
  };
  return pages[route.path.split("/")[1] ?? ""] ?? "Home";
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
  if (isWriting(e.target) || e.ctrlKey || e.metaKey || e.altKey || paletteOpen.value) return;
  if (e.key === "?") shortcuts.value = true;
  else if (e.key === "g") gPending = Date.now();
  else if (Date.now() - gPending < 1200) {
    const to = { h: "/", e: "/engagements", f: "/findings", n: "/inbox", r: "/retests", s: "/systems", i: "/insights", l: "/library/templates" }[e.key];
    gPending = 0;
    if (to) await navigateTo(to);
  }
});
</script>

<template>
  <!-- Clipped, not hidden: a hidden box still scrolls when something inside it gets the focus. -->
  <div class="flex h-dvh flex-col overflow-clip bg-bg">
    <DemoBar v-if="me?.demo" />
    <div class="flex min-h-0 flex-1">
      <aside
        class="hidden shrink-0 overflow-hidden bg-panel transition-[width,visibility] duration-200 ease-out lg:block"
        :class="visible ? 'w-[15rem]' : 'invisible w-0'"
        :inert="!visible"
      >
        <AppSidebar v-if="!fullBleed || visible" class="w-[15rem] border-r border-line" @collapse="toggle" />
      </aside>

      <Sheet v-model:open="mobileOpen" side="left" width-class="w-[min(86vw,300px)]">
        <AppSidebar mobile @navigate="mobileOpen = false" @collapse="mobileOpen = false" />
      </Sheet>

      <div class="relative flex min-w-0 flex-1 flex-col">
        <header v-if="!fullBleed" class="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-panel px-3 sm:h-16 sm:gap-2 sm:px-6 xl:px-9">
          <button type="button" class="sk-icon-button -ml-1 lg:hidden" aria-label="Open navigation" @click="mobileOpen = true">
            <Icon name="panel-left" :size="19" />
          </button>
          <Tooltip v-if="!visible" content="Show sidebar" shortcut="Mod+\">
            <button type="button" class="sk-icon-button -ml-2 max-lg:hidden" aria-label="Show sidebar" @click="toggle">
              <Icon name="panel-left" :size="18" />
            </button>
          </Tooltip>
          <NuxtLink to="/" class="hidden min-w-0 items-center gap-2 text-sm font-medium text-muted hover:text-ink sm:flex">
            <Icon name="building-2" :size="16" class="shrink-0" />
            <span class="truncate">{{ me?.org?.name || "Workspace" }}</span>
          </NuxtLink>
          <Icon name="chevron-right" :size="14" class="mx-0.5 hidden shrink-0 text-faint sm:inline" />
          <img :src="appIcon" class="mr-1 size-6 shrink-0 object-contain sm:hidden" alt="" />
          <span class="truncate font-display text-xl font-extrabold tracking-[-.05em] sm:hidden">{{ appTitle }}</span>
          <span class="hidden truncate text-base font-semibold tracking-tight sm:inline">{{ area }}</span>
          <button
            type="button"
            aria-label="Search workspace"
            class="ml-auto flex h-10 shrink-0 items-center justify-center gap-2 rounded-md px-2.5 text-sm text-muted hover:border-line-strong hover:text-ink sm:mr-2 sm:h-9 sm:w-[14rem] sm:border sm:border-line sm:bg-bg xl:w-[18rem]"
            @click="paletteOpen = true"
          >
            <Icon name="search" :size="17" />
            <span class="hidden min-w-0 flex-1 truncate text-left sm:block">Search workspace</span>
            <Kbd class="max-sm:hidden" shortcut="Mod+K" />
          </button>
          <Tooltip content="Keyboard shortcuts" shortcut="?">
            <button type="button" class="sk-icon-button max-sm:hidden" aria-label="Keyboard shortcuts" @click="shortcuts = true">
              <Icon name="keyboard" :size="19" />
            </button>
          </Tooltip>
          <Tooltip content="Toggle light and dark mode">
            <button type="button" class="sk-icon-button" aria-label="Toggle light and dark mode" @click="choose(dark ? 'light' : 'dark')">
              <Icon name="moon" :size="18" class="dark:hidden" />
              <Icon name="sun" :size="18" class="hidden dark:block" />
            </button>
          </Tooltip>
        </header>
        <main class="relative min-h-0 flex-1 overflow-clip">
          <slot />
        </main>
      </div>
    </div>

    <AppPalette />
    <ShortcutsDialog />
    <AboutDialog />
    <TimeAwayDialog />
    <PluginConfirm />
    <RequestDialog />
    <AppPictureEditor />
  </div>
</template>
