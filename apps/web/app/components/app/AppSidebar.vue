<script setup lang="ts">
import { accentShades, menuClass } from "@flawtrail/core";
import { Avatar, Icon, Menu, Tooltip } from "@flawtrail/ui";
import type { MenuEntry } from "@flawtrail/ui";

// The app's left navigation, by role: testers work through engagements,
// triage and retests; system owners through their findings and systems.

defineProps<{ mobile?: boolean }>();
const emit = defineEmits<{ navigate: []; collapse: [] }>();

const { me, user, can, isOwner, atCustomer, signOut } = useMe();
const { brand, look } = useBrand();
const config = useRuntimeConfig();
const libraryOpen = ref(true);
const recentOpen = ref(true);
const route = useRoute();
const { dark, mode, choose } = useAppearance();
const { counts, recent, load: loadWaiting } = useWaiting();
const { plugins, views: pluginViews } = usePlugins();
const { counts: pluginCounts, load: loadPluginCounts } = usePluginCounts();
const { count: pluginUpdates, label: pluginUpdatesLabel } = usePluginUpdates();
const { any: anyCustomer } = useCustomers();
const { offered: offersAway, show: showAway } = useTimeAway();

interface NavItem {
  to: string;
  label: string;
  icon: string;
  exact?: boolean;
  count?: number;
  countLabel?: string;
  alert?: boolean;
}

const nav = computed<NavItem[]>(() => {
  const c = counts.value;
  const qa = c.review + c.changes;
  return [
    { to: "/", label: $t("app.menu.home"), icon: "house", exact: true },
    { to: "/engagements", label: $t("app.menu.engagements"), icon: "layers" },
    { to: "/findings", label: isOwner.value && !atCustomer.value ? $t("app.menu.myFindings") : $t("app.menu.findings"), icon: "shield-alert", count: isOwner.value ? c.mine : qa, countLabel: isOwner.value ? c.overdue ? $t("app.menu.openOverdue") : $t("app.menu.openFindings") : $t("app.menu.toCheck"), alert: c.overdue > 0 && isOwner.value },
    ...(can("inbox.triage") ? [{ to: "/inbox", label: $t("app.menu.inbox"), icon: "inbox", count: c.inbox, countLabel: $t("app.menu.toSort") }] : can("findings.write") ? [{ to: "/inbox", label: $t("app.menu.myReports"), icon: "inbox" }] : []),
    ...(can("retests.perform") ? [{ to: "/retests", label: $t("app.menu.retests"), icon: "repeat", count: c.retests }] : []),
    ...(c.requests || (can("findings.write") && plugins.value.some((p) => p.asks)) ? [{ to: "/requests", label: $t("app.menu.requests"), icon: "hand", count: c.requests, countLabel: $t("app.menu.waitingForYes") }] : []),
    { to: "/systems", label: $t("app.menu.systems"), icon: "server" },
    ...(can("inventory.view") || can("inventory.view_all") ? [{ to: "/inventory", label: $t("app.menu.inventory"), icon: "network" }] : []),
    ...(anyCustomer.value ? [{ to: "/customers", label: $t("app.menu.customers"), icon: "building-2" }] : []),
  ];
});
const library = computed<NavItem[]>(() =>
  can("findings.write") || can("library.manage")
    ? [
        { to: "/library/templates", label: $t("app.menu.templates"), icon: "file-text" },
        { to: "/library/checklists", label: $t("app.menu.checklists"), icon: "list-checks" },
        { to: "/library/snippets", label: $t("app.menu.snippets"), icon: "text-quote" },
        ...(can("library.manage") ? [{ to: "/library/synonyms", label: $t("app.menu.synonyms"), icon: "replace-all" }] : []),
        ...(can("components.manage") ? [{ to: "/library/components", label: $t("app.menu.components"), icon: "puzzle" }] : []),
        ...(can("fields.manage") ? [{ to: "/library/fields", label: $t("app.menu.fields"), icon: "list" }] : []),
      ]
    : [],
);
const screens = computed<NavItem[]>(() => pluginViews("sidebar").map(({ plugin, view }) => ({ to: `/plugins/${plugin.id}/${view.id}`, label: view.title, icon: view.icon, count: pluginCounts.value[`${plugin.id}/${view.id}`], countLabel: $t("app.menu.waitingForYou") })));
const org = computed<NavItem[]>(() => [
  ...(can("insights.view") ? [{ to: "/insights", label: $t("app.menu.insights"), icon: "chart-column" }] : []),
  ...(can("audit.view") ? [{ to: "/activity", label: $t("app.menu.auditLog"), icon: "activity" }] : []),
  { to: "/settings", label: $t("app.menu.settings"), icon: "settings", count: pluginUpdates.value, countLabel: pluginUpdatesLabel.value },
]);

function active(to: string, exact = false) {
  // Asking for a test begins with a system. What was asked for is listed under Engagements.
  if (route.path === "/ask") return to === "/systems";
  if (route.path.startsWith("/ask/")) return to === "/engagements";
  return exact ? route.path === to : route.path === to || route.path.startsWith(`${to}/`);
}

const accountMenu = computed<MenuEntry[]>(() => [
  { group: user.value?.email ?? "" },
  { label: me.value?.demo ? $t("app.demo.switch") : $t("app.menu.account"), icon: "user-round", onSelect: () => {
    emit("navigate");
    return navigateTo(me.value?.demo ? "/login" : "/settings/account");
  } },
  ...(offersAway.value ? [{ label: $t("app.menu.timeAway"), icon: "calendar-off", onSelect: () => {
    emit("navigate");
    void showAway();
  } }] : []),
  {
    label: $t("app.menu.appearance"),
    icon: dark.value ? "moon" : "sun",
    children: [
      { label: $t("app.menu.light"), icon: "sun", checked: mode.value === "light", onSelect: () => choose("light") },
      { label: $t("app.menu.dark"), icon: "moon", checked: mode.value === "dark", onSelect: () => choose("dark") },
      { label: $t("app.menu.matchSystem"), icon: "monitor", checked: mode.value === "system", onSelect: () => choose("system") },
      { separator: true },
      { label: $t("app.menu.textSize"), icon: "type", onSelect: () => {
        emit("navigate");
        return navigateTo("/settings/display");
      } },
    ],
  },
  { label: $t("app.menu.shortcuts"), icon: "keyboard", shortcut: "?", onSelect: () => useState("shortcuts-open").value = true },
  { label: $t("app.about.title", { name: config.public.appName }), icon: "info", onSelect: () => useState("about-open").value = true },
  { separator: true },
  { label: $t("app.common.signOut"), icon: "log-out", onSelect: signOut },
]);

const avatar = computed(() => (look.value.menu === "colour" ? "var(--sk-raised)" : brand.value.accent ? accentShades(brand.value.accent).light["--sk-accent"] : "#6952cb"));

// The layout fetches them with the first page.
const cameWithPage = useNuxtApp().isHydrating;
onMounted(() => !cameWithPage && loadWaiting());
watch(() => route.path, loadWaiting);
onMounted(() => loadPluginCounts());
watch(() => route.path, () => loadPluginCounts(60_000));
</script>

<template>
  <nav :class="['flex h-full flex-col bg-panel text-sm text-ink', menuClass(look.menu)]" :aria-label="$t('app.menu.label')">
    <div class="flex h-16 shrink-0 items-center gap-1 px-4">
      <NuxtLink to="/" class="flex min-w-0 flex-1 items-center" @click="emit('navigate')"><AppLogo /></NuxtLink>
      <Tooltip :content="$t('app.menu.hide')" shortcut="Mod+\">
        <button type="button" class="sk-icon-button -mr-1" :aria-label="mobile ? $t('app.menu.close') : $t('app.menu.hide')" @click="emit('collapse')">
          <Icon :name="mobile ? 'x' : 'panel-left-close'" :size="17" />
        </button>
      </Tooltip>
    </div>

    <div class="nav-scroll sk-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-3.5 pb-5 pt-3 max-lg:space-y-3 max-lg:pt-1">
      <section>
        <h2 class="nav-label">{{ mobile ? me?.org?.name || $t("app.menu.workspace") : $t("app.menu.workspace") }}</h2>
        <div class="grid gap-1">
          <SidebarLink v-for="n in nav" :key="n.to" :item="n" :active="active(n.to, n.exact)" @click="emit('navigate')" />
        </div>
      </section>

      <section v-if="library.length">
        <button type="button" class="nav-label hover:text-ink" :aria-expanded="libraryOpen" @click="libraryOpen = !libraryOpen">
          {{ $t("app.menu.library") }} <Icon name="chevron-down" :size="14" class="transition-transform" :class="!libraryOpen && '-rotate-90'" />
        </button>
        <div v-show="libraryOpen" class="grid gap-1">
          <SidebarLink v-for="n in library" :key="n.to" :item="n" :active="active(n.to)" @click="emit('navigate')" />
        </div>
      </section>

      <section v-if="screens.length">
        <h2 class="nav-label">{{ $t("app.menu.plugins") }}</h2>
        <div class="grid gap-1">
          <SidebarLink v-for="n in screens" :key="n.to" :item="n" :active="active(n.to)" @click="emit('navigate')" />
        </div>
      </section>

      <section>
        <h2 class="nav-label">{{ $t("app.menu.organisation") }}</h2>
        <div class="grid gap-1">
          <SidebarLink v-for="n in org" :key="n.to" :item="n" :active="active(n.to)" @click="emit('navigate')" />
        </div>
      </section>

      <section v-if="recent.length && !isOwner">
        <button type="button" class="nav-label hover:text-ink" :aria-expanded="recentOpen" @click="recentOpen = !recentOpen">
          {{ $t("app.menu.recent") }} <Icon name="chevron-down" :size="14" class="transition-transform" :class="!recentOpen && '-rotate-90'" />
        </button>
        <div v-show="recentOpen" class="flex flex-col gap-1">
          <NuxtLink
            v-for="e in recent.slice(0, 5)"
            :key="e.id"
            :to="`/engagements/${e.id}`"
            :title="`${e.code} · ${e.title} · ${engagementStatusMeta(e.status).label}`"
            class="flex min-h-8 items-center gap-3 rounded-md px-3 text-ink-2 transition-colors hover:bg-hover/60 hover:text-ink max-lg:min-h-11"
            :class="route.path.startsWith(`/engagements/${e.id}`) && 'bg-active text-accent'"
            @click="emit('navigate')"
          >
            <EngagementStatusBadge :status="e.status" size="xs" class="mx-1 shrink-0 [&>span:last-child]:sr-only" />
            <span class="truncate">{{ e.title }}</span>
          </NuxtLink>
        </div>
      </section>
    </div>

    <div class="shrink-0 border-t border-line p-3 max-lg:py-2">
      <Menu :items="accountMenu" placement="top-start" width="w-60">
        <button type="button" class="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover">
          <Avatar :name="user?.name ?? '?'" :size="34" :color="avatar" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-semibold text-ink">{{ user?.name }}</span>
            <span class="block truncate text-xs text-muted">{{ user?.roleName }}</span>
          </span>
          <Icon name="ellipsis" :size="17" class="text-muted" />
        </button>
      </Menu>
    </div>
  </nav>
</template>

<style scoped>
@media (min-width: 1024px) and (max-height: 800px) {
  .nav-scroll { padding-block: 4px 12px; }
  .nav-scroll > section:not(:last-child) { margin-bottom: 10px; }
  .nav-scroll :deep(a) { min-height: 30px; }
}
.nav-label {
  display: flex;
  width: 100%;
  justify-content: space-between;
  align-items: center;
  padding: 0 12px;
  margin-bottom: 5px;
  min-height: 22px;
  font-size: 0.65625rem;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: .085em;
  color: var(--sk-muted);
}
</style>
