<script setup lang="ts">
import { Button, EmptyState, TextField } from "@flawtrail/ui";
import type { GroupItem } from "~/components/settings/GroupEditor.vue";

// Groups of people that get systems and fixes together: a team of developers, say.

useHead({ title: "Groups" });
const { data, refresh } = mustLoad(await useFetch("/api/groups", { default: () => ({ customers: [], services: [], items: [] }) }));
const query = ref("");
const rows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return data.value.items.filter((g) => !q || [g.name, g.description, g.customer?.name ?? "", ...g.members.map((m) => m.name)].some((s) => s.toLowerCase().includes(q)));
});
const editing = ref<GroupItem | null>(null);
const open = ref(false);
function edit(g: GroupItem | null) {
  editing.value = g;
  open.value = true;
}
const active = (g: GroupItem) => g.members.filter((m) => m.active);
const kept = (g: GroupItem) => (g.source ? (data.value.services.find((s) => s.id === g.source)?.label ?? g.source) : "");
</script>

<template>
  <AppPage title="Groups" description="Teams, such as a group of developers. Make a group an owner of a system or assign a finding to it, and everyone in the group gets access. What they can do there depends on their role.">
    <template #actions>
      <Button variant="primary" icon="plus" @click="edit(null)">New group</Button>
    </template>

    <TextField v-if="data.items.length > 8" v-model="query" size="sm" icon="search" placeholder="Search group or person" aria-label="Search groups" class="mb-3 w-full @[31rem]/page:w-72" />
    <table v-if="rows.length" class="sk-table sk-directory table-fixed">
      <thead>
        <tr>
          <th>Group</th>
          <th class="w-20 text-right @[34rem]/page:w-52 @[34rem]/page:text-left @[52rem]/page:w-80">Members</th>
          <th class="hidden w-28 text-right @[44rem]/page:table-cell">Systems</th>
          <th class="hidden w-24 text-right @[44rem]/page:table-cell">Findings</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="g in rows" :key="g.id" data-href tabindex="0" class="focus-visible:bg-hover focus-visible:outline-none" @click="edit(g)" @keydown.enter="edit(g)">
          <td class="py-2">
            <div class="flex min-w-0 items-center gap-3">
              <PersonAvatar :person="{ name: g.name, kind: 'group' }" :size="26" />
              <div class="min-w-0">
                <p class="font-medium text-ink [overflow-wrap:anywhere]">{{ g.name }}</p>
                <p v-if="g.customer || g.description" class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]">{{ [g.customer?.name, g.description].filter(Boolean).join(": ") }}</p>
              </div>
            </div>
          </td>
          <td class="text-right @[34rem]/page:text-left">
            <span class="tabular-nums text-ink-2 @[34rem]/page:hidden">{{ active(g).length }}</span>
            <span class="hidden truncate text-ink-2 @[34rem]/page:block" :title="active(g).map((m) => m.name).join(', ')">{{ active(g).map((m) => m.name).join(", ") || "No members yet" }}</span>
            <span v-if="g.source" class="hidden truncate text-xs text-muted @[34rem]/page:block">Synced from {{ kept(g) }}</span>
          </td>
          <td class="hidden text-right tabular-nums text-ink-2 @[44rem]/page:table-cell">{{ g.systems.length || "" }}<span v-if="!g.systems.length" class="text-faint">—</span></td>
          <td class="hidden text-right tabular-nums text-ink-2 @[44rem]/page:table-cell">{{ g.fixes || "" }}<span v-if="!g.fixes" class="text-faint">—</span></td>
        </tr>
      </tbody>
    </table>
    <EmptyState v-else icon="users-round" :title="query ? 'No group matches' : 'No groups yet'" :description="query ? 'Search by group name or member.' : 'Add the teams that fix findings. Choose the members yourself, or sync them from Microsoft Entra ID or another identity provider.'" compact>
      <Button v-if="!query" variant="primary" icon="plus" @click="edit(null)">New group</Button>
    </EmptyState>

    <GroupEditor v-model:open="open" :group="editing" :services="data.services" :customers="data.customers" @changed="refresh()" />
  </AppPage>
</template>
