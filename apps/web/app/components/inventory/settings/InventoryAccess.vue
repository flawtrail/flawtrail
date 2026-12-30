<script setup lang="ts">
import { Checkbox, Icon, LoadingText } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// Which roles open the inventory, and how much of it. These are the same roles as under Settings, Roles, so the two can't
// say different things. What somebody ticks is saved with the rest of the page.
type Access = InternalApi["/api/inventory/settings/access"]["get"];
type Role = Access["roles"][number];
const props = defineProps<{ access: Access | null }>();
const { roles: pending } = useInventorySettings();

const short = (key: string) => key.slice("inventory.".length) as "view" | "view_all" | "export" | "edit" | "review" | "originals" | "manage";
const has = (r: Role): string[] => pending.value[r.id] ?? r.has;
const ticked = (r: Role, p: string) => has(r).includes(p);
/** Nobody gives, or takes, what they don't have themselves. */
const fixed = (r: Role, p: string) => !props.access?.edits || !!r.fixed || !props.access.gives.includes(p as Access["gives"][number]);
function tick(r: Role, p: string, on: boolean) {
  const next = on ? [...has(r), p] : has(r).filter((x) => x !== p);
  const { [r.id]: _, ...others } = pending.value;
  pending.value = [...next].sort().join() === [...r.has].sort().join() ? others : { ...others, [r.id]: next };
}
/** Everything but setting it up needs somebody to see assets first. */
const blind = (r: Role) => has(r).some((p) => !["inventory.view", "inventory.view_all", "inventory.manage"].includes(p)) && !ticked(r, "inventory.view") && !ticked(r, "inventory.view_all");
const people = (r: Role) => {
  const { here, some, theirs } = r.people;
  const all = here + some + theirs;
  return all ? $t("inventory.settings.access.people", { count: all }) : $t("inventory.settings.access.nobody");
};
const beside = (r: Role) => [r.people.some && $t("inventory.settings.access.someOf", { count: r.people.some }), r.people.theirs && $t("inventory.settings.access.theirs", { count: r.people.theirs })].filter(Boolean).join(", ");
const why = (r: Role) => (r.fixed === "admin" ? $t("inventory.settings.access.admin") : r.fixed === "more" ? $t("inventory.settings.access.more") : "");

/** How many people can do each of these, as it stands in the table now. */
const reached = (p: string) => (props.access?.roles ?? []).filter((r) => ticked(r, p)).reduce((n, r) => {
  const about = props.access!.permissions.find((x) => x.key === p)!;
  return n + r.people.here + (about.everywhere ? 0 : r.people.some) + (about.forCustomers ? r.people.theirs : 0);
}, 0);
</script>

<template>
  <SettingsSection :title="$t('inventory.settings.access.title')" :description="$t('inventory.settings.access.help')" stacked>
    <LoadingText v-if="!access" />
    <template v-else>
      <p v-if="!access.edits" class="flex items-start gap-2 text-sm text-muted"><Icon name="lock" :size="15" class="mt-0.5 shrink-0" />{{ $t("inventory.settings.access.readOnly") }}</p>
      <!-- Wide enough: roles against permissions. -->
      <table class="w-full table-fixed text-sm @max-[48rem]/fields:hidden" :aria-label="$t('inventory.settings.access.title')">
        <thead>
          <tr class="border-b border-line align-bottom text-left text-xs text-muted">
            <th scope="col" class="w-[24%] pr-3 pb-2 font-medium">{{ $t("inventory.settings.access.role") }}</th>
            <th v-for="p in access.permissions" :key="p.key" scope="col" class="px-2 pb-2 text-center font-medium">{{ $t(`inventory.settings.access.can.${short(p.key)}`) }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="r in access.roles" :key="r.id">
            <th scope="row" class="py-2.5 pr-3 text-left font-normal">
              <span class="block font-medium text-ink [overflow-wrap:anywhere]">{{ r.name }}</span>
              <span class="block text-xs text-muted">{{ [people(r), beside(r)].filter(Boolean).join(", ") }}</span>
              <span v-if="why(r)" class="block text-xs text-muted">{{ why(r) }}</span>
              <span v-if="blind(r)" class="block text-xs text-warning">{{ $t("inventory.settings.access.blind") }}</span>
            </th>
            <td v-for="p in access.permissions" :key="p.key" class="px-2 py-2.5 text-center">
              <span class="inline-flex"><Checkbox :model-value="ticked(r, p.key)" :disabled="fixed(r, p.key)" :aria-label="$t('inventory.settings.access.cell', { role: r.name, can: $t(`inventory.settings.access.can.${short(p.key)}`) })" @update:model-value="(on: boolean) => tick(r, p.key, on)" /></span>
            </td>
          </tr>
        </tbody>
      </table>
      <!-- Not wide enough: role by role. -->
      <ul class="divide-y divide-line @min-[48rem]/fields:hidden">
        <li v-for="r in access.roles" :key="r.id" class="py-3 first:pt-0">
          <p class="font-medium text-ink [overflow-wrap:anywhere]">{{ r.name }}</p>
          <p class="text-xs text-muted">{{ [people(r), beside(r)].filter(Boolean).join(", ") }}</p>
          <p v-if="why(r)" class="text-xs text-muted">{{ why(r) }}</p>
          <div role="group" :aria-label="r.name" class="mt-2 grid gap-2"><Checkbox v-for="p in access.permissions" :key="p.key" :model-value="ticked(r, p.key)" :disabled="fixed(r, p.key)" :label="$t(`inventory.settings.access.can.${short(p.key)}`)" @update:model-value="(on: boolean) => tick(r, p.key, on)" /></div>
          <p v-if="blind(r)" class="mt-2 text-xs text-warning">{{ $t("inventory.settings.access.blind") }}</p>
        </li>
      </ul>
      <dl class="mt-2 grid gap-x-8 gap-y-3 border-t border-line pt-4 text-sm @[48rem]/fields:grid-cols-2">
        <div v-for="p in access.permissions" :key="p.key">
          <dt class="font-medium text-ink">{{ $t(`inventory.settings.access.can.${short(p.key)}`) }} <span class="ml-1 font-normal text-muted tabular-nums">{{ $t("inventory.settings.access.people", { count: reached(p.key) }) }}</span></dt>
          <dd class="mt-0.5 text-xs leading-relaxed text-muted">{{ $t(`inventory.settings.access.about.${short(p.key)}`) }}</dd>
        </div>
      </dl>
      <ul class="list-disc space-y-1.5 border-t border-line pt-4 pl-4 text-sm text-ink-2">
        <li>{{ $t("inventory.settings.access.customers") }}</li>
        <li>{{ $t("inventory.settings.access.fieldsToo") }}</li>
        <li>{{ access.programs ? $t("inventory.settings.access.programs", { count: access.programs }) : $t("inventory.settings.access.noPrograms") }}</li>
      </ul>
      <p v-if="access.edits" class="text-sm text-muted">{{ $t("inventory.settings.access.sameRoles") }} <NuxtLink to="/settings/roles" class="sk-link">{{ $t("inventory.settings.access.toRoles") }}</NuxtLink></p>
    </template>
  </SettingsSection>
</template>
