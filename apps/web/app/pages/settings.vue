<script setup lang="ts">
import type { Permission } from "@flawtrail/core";

// Settings: a quiet section list beside the page. The theme designer opts
// out (fullBleed) and takes the whole window.

const route = useRoute();
const { me, can } = useMe();
const { manage: managesCustomers } = useCustomers();
const { count: pluginUpdates, label: pluginUpdatesLabel } = usePluginUpdates();

const sections: { to: string; label: string; icon: string; need?: Permission; when?: () => boolean; group: "organisation" | "access" | "you" }[] = [
  { to: "/settings", label: $t("settings.menu.organisationPage"), icon: "building-2", need: "settings.manage", group: "organisation" },
  { to: "/settings/appearance", label: $t("app.menu.appearance"), icon: "paintbrush", need: "settings.manage", group: "organisation" },
  { to: "/settings/themes", label: $t("settings.menu.themes"), icon: "palette", need: "themes.manage", group: "organisation" },
  { to: "/settings/asking", label: $t("settings.menu.asking"), icon: "clipboard", need: "settings.manage", group: "organisation" },
  { to: "/settings/inventory", label: $t("inventory.title"), icon: "network", need: "inventory.manage", group: "organisation" },
  { to: "/settings/ai", label: $t("settings.menu.ai"), icon: "sparkles", need: "settings.manage", group: "organisation" },
  { to: "/settings/email", label: $t("settings.menu.email"), icon: "mail", need: "settings.manage", group: "organisation" },
  { to: "/settings/webhooks", label: $t("settings.menu.webhooks"), icon: "webhook", need: "settings.manage", group: "organisation" },
  { to: "/settings/plugins", label: $t("app.menu.plugins"), icon: "blocks", need: "plugins.manage", group: "organisation" },
  { to: "/settings/backups", label: $t("settings.menu.backups"), icon: "archive", need: "settings.manage", group: "organisation" },
  { to: "/settings/old-engagements", label: $t("settings.menu.oldEngagements"), icon: "calendar-clock", need: "settings.manage", group: "organisation" },
  { to: "/settings/status", label: $t("settings.menu.status"), icon: "heart-pulse", need: "settings.manage", group: "organisation" },
  { to: "/settings/people", label: $t("settings.menu.people"), icon: "users", need: "users.manage", group: "access" },
  { to: "/settings/groups", label: $t("settings.menu.groups"), icon: "users-round", need: "users.manage", group: "access" },
  { to: "/settings/vendors", label: $t("settings.menu.vendors"), icon: "handshake", need: "users.manage", group: "access" },
  // The same page as in the main menu, that has it once there is a customer. This is the way in before that.
  { to: "/settings/customers", label: $t("app.menu.customers"), icon: "building-2", when: () => managesCustomers.value, group: "access" },
  { to: "/settings/agents", label: $t("settings.menu.agents"), icon: "bot", need: "agents.manage", group: "access" },
  { to: "/settings/api-reference", label: $t("settings.menu.apiReference"), icon: "book-open", need: "agents.manage", group: "access" },
  { to: "/settings/roles", label: $t("settings.menu.roles"), icon: "shield", need: "users.manage", group: "access" },
  { to: "/settings/sign-in", label: $t("settings.menu.signIn"), icon: "key-round", need: "settings.manage", group: "access" },
  // Nobody has an account of their own in a demo.
  { to: "/settings/account", label: $t("settings.menu.account"), icon: "user-round", when: () => !me.value?.demo, group: "you" },
  { to: "/settings/notifications", label: $t("settings.menu.notifications"), icon: "bell", when: () => !me.value?.demo, group: "you" },
  { to: "/settings/display", label: $t("settings.menu.display"), icon: "monitor", group: "you" },
];
const visible = computed(() => sections.filter((s) => (!s.need || can(s.need)) && (!s.when || s.when())).map((s) => (s.to === "/settings/plugins" ? { ...s, count: pluginUpdates.value, countLabel: pluginUpdatesLabel.value } : s)));
const groups = computed(() => [...new Set(visible.value.map((s) => s.group))].map((g) => ({ label: $t(`settings.menu.${g}`), items: visible.value.filter((s) => s.group === g) })));
const isActive = (to: string) => (to === "/settings" ? route.path === "/settings" : route.path.startsWith(to));

/** A page that isn't for them, such as /settings for someone who can't manage the organisation. It isn't even loaded. */
const elsewhere = computed(() => {
  const at = sections.find((s) => route.path === s.to || (s.to !== "/settings" && route.path.startsWith(`${s.to}/`)));
  return !!at && !visible.value.some((s) => s.to === at.to);
});
// They go to the first page they can open.
watchEffect(() => {
  if (elsewhere.value) navigateTo(visible.value.find((s) => s.to.startsWith("/settings"))?.to ?? "/settings/display", { replace: true });
});
const fullBleed = computed(() => !!route.meta.fullBleed);
</script>

<template>
  <NuxtPage v-if="fullBleed && !elsewhere" />
  <div v-else class="flex h-full min-h-0">
    <nav :lang="route.meta.inEnglish ? appLanguage() : undefined" class="sk-scroll hidden w-[13rem] shrink-0 overflow-y-auto border-r border-line bg-panel px-2 py-6 md:block xl:w-[15rem] xl:px-3" :aria-label="$t('app.menu.settings')">
      <p class="mb-4 px-2.5 font-display text-lg font-bold tracking-tight text-ink">{{ $t("app.menu.settings") }}</p>
      <UpdateNotice class="mb-5" />
      <div v-for="g in groups" :key="g.label" class="mb-5">
        <p class="mb-1.5 px-2.5 text-2xs font-semibold tracking-wider text-muted uppercase">{{ g.label }}</p>
        <div class="grid gap-1">
          <SidebarLink v-for="s in g.items" :key="s.to" :item="s" :active="isActive(s.to)" small />
        </div>
      </div>
    </nav>
    <div class="flex min-w-0 flex-1 flex-col">
      <div class="grid gap-2 border-b border-line px-4 py-2 sm:px-6 md:hidden">
        <Select
          :model-value="visible.find((s) => isActive(s.to))?.to ?? ''"
          :options="visible.map((s) => ({ label: 'count' in s && s.count ? $t('settings.menu.withUpdates', { page: s.label, count: s.count }) : s.label, value: s.to }))"
          size="sm"
          :aria-label="$t('app.menu.settings')"
          @update:model-value="(v?: string | null) => v && navigateTo(v)"
        />
        <UpdateNotice />
      </div>
      <!-- The title is in the same place on all of these pages, so it doesn't slide in. -->
      <div class="min-h-0 flex-1 [--sk-arrive-from:0px]"><NuxtPage v-if="!elsewhere" /></div>
    </div>
  </div>
</template>
