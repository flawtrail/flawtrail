<script setup lang="ts">
import type { Permission } from "@flawtrail/core";

// Settings: a quiet section list beside the page. The theme designer opts
// out (fullBleed) and takes the whole window.

const route = useRoute();
const { me, can } = useMe();
const { manage: managesCustomers } = useCustomers();
const { count: pluginUpdates, label: pluginUpdatesLabel } = usePluginUpdates();

const sections: { to: string; label: string; icon: string; need?: Permission; when?: () => boolean; group: string }[] = [
  { to: "/settings", label: "Organisation and SLAs", icon: "building-2", need: "settings.manage", group: "Organisation" },
  { to: "/settings/appearance", label: "Appearance", icon: "paintbrush", need: "settings.manage", group: "Organisation" },
  { to: "/settings/themes", label: "Report themes", icon: "palette", need: "themes.manage", group: "Organisation" },
  { to: "/settings/ai", label: "AI assistant", icon: "sparkles", need: "settings.manage", group: "Organisation" },
  { to: "/settings/email", label: "Email", icon: "mail", need: "settings.manage", group: "Organisation" },
  { to: "/settings/webhooks", label: "Webhooks", icon: "webhook", need: "settings.manage", group: "Organisation" },
  { to: "/settings/plugins", label: "Plugins", icon: "blocks", need: "plugins.manage", group: "Organisation" },
  { to: "/settings/backups", label: "Backups", icon: "archive", need: "settings.manage", group: "Organisation" },
  { to: "/settings/old-engagements", label: "Old engagements", icon: "calendar-clock", need: "settings.manage", group: "Organisation" },
  { to: "/settings/status", label: "Status", icon: "heart-pulse", need: "settings.manage", group: "Organisation" },
  { to: "/settings/people", label: "People", icon: "users", need: "users.manage", group: "Access" },
  { to: "/settings/groups", label: "Groups", icon: "users-round", need: "users.manage", group: "Access" },
  { to: "/settings/vendors", label: "Consultancies", icon: "handshake", need: "users.manage", group: "Access" },
  // Its own page, in the menu once there is one. This is the way in before that.
  { to: "/customers", label: "Customers", icon: "building-2", when: () => managesCustomers.value, group: "Access" },
  { to: "/settings/agents", label: "Agents and tokens", icon: "bot", need: "agents.manage", group: "Access" },
  { to: "/settings/api-reference", label: "API reference", icon: "book-open", need: "agents.manage", group: "Access" },
  { to: "/settings/roles", label: "Roles", icon: "shield", need: "users.manage", group: "Access" },
  { to: "/settings/sign-in", label: "Sign-in", icon: "key-round", need: "settings.manage", group: "Access" },
  // Nobody has an account of their own in a demo.
  { to: "/settings/account", label: "Your account", icon: "user-round", when: () => !me.value?.demo, group: "You" },
  { to: "/settings/notifications", label: "Notifications", icon: "bell", when: () => !me.value?.demo, group: "You" },
  { to: "/settings/display", label: "Display", icon: "monitor", group: "You" },
];
const visible = computed(() => sections.filter((s) => (!s.need || can(s.need)) && (!s.when || s.when())).map((s) => (s.to === "/settings/plugins" ? { ...s, count: pluginUpdates.value, countLabel: pluginUpdatesLabel.value } : s)));
const groups = computed(() => [...new Set(visible.value.map((s) => s.group))].map((g) => ({ label: g, items: visible.value.filter((s) => s.group === g) })));
const isActive = (to: string) => (to === "/settings" ? route.path === "/settings" : route.path.startsWith(to));

// /settings for someone who can't manage the organisation: go to the first page they can open.
watchEffect(() => {
  const hidden = sections.some((s) => s.when && !s.when() && s.to === route.path);
  if (hidden || (route.path === "/settings" && !can("settings.manage"))) navigateTo(visible.value.find((s) => s.to.startsWith("/settings"))?.to ?? "/settings/display", { replace: true });
});
const fullBleed = computed(() => !!route.meta.fullBleed);
</script>

<template>
  <NuxtPage v-if="fullBleed" />
  <div v-else class="flex h-full min-h-0">
    <nav class="sk-scroll hidden w-[13rem] shrink-0 overflow-y-auto border-r border-line bg-panel px-2 py-6 md:block xl:w-[15rem] xl:px-3" aria-label="Settings">
      <p class="mb-4 px-2.5 font-display text-lg font-bold tracking-tight text-ink">Settings</p>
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
          :options="visible.map((s) => ({ label: 'count' in s && s.count ? `${s.label} (${plural(s.count, 'update')})` : s.label, value: s.to }))"
          size="sm"
          @update:model-value="(v?: string | null) => v && navigateTo(v)"
        />
        <UpdateNotice />
      </div>
      <div class="min-h-0 flex-1"><NuxtPage /></div>
    </div>
  </div>
</template>
