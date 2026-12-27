<script setup lang="ts">
import { Button, Icon, Popover, Spinner } from "@flawtrail/ui";

// Who somebody is and how to reach them, behind their name, and the way to their
// page (pages/people/[id].vue). What is in the slot
// opens it; without one that is the name itself. Not for a name inside another
// button: put `icon` next to that one.
const props = defineProps<{ person: { id: string; name: string; kind?: string | null; title?: string | null }; size?: number; icon?: boolean }>();
defineSlots<{ default?: () => unknown }>();
defineOptions({ inheritAttrs: false });

interface Reach { email: string; phone: string }
interface Card {
  title: string; active: boolean; worksAt: string | null; about: string; awayUntil: string | null;
  reach: Reach | null;
  answersFor: { id: string; name: string; reach: Reach | null } | null;
  systems: { id: string; key: string; name: string }[];
  groups: { id: string; name: string }[];
}
const open = ref(false);
const card = ref<Card | null>(null);
const problem = ref("");
watch(open, async (now) => {
  if (!now) return;
  problem.value = "";
  try {
    card.value = await $fetch<Card>(`/api/people/${props.person.id}`);
  } catch (e) {
    problem.value = (e as { statusCode?: number }).statusCode === 404 ? $t("app.person.noReach") : errorMessage(e);
  }
});
const reach = computed(() => card.value?.reach ?? card.value?.answersFor?.reach ?? null);
</script>

<template>
  <!-- A plugin's account is only a name. -->
  <PersonName v-if="person.kind === 'plugin'" :person="person" :size="size" v-bind="$attrs" />
  <GroupCard v-else-if="person.kind === 'group'" :group="person" :size="size" :icon="icon" v-bind="$attrs"><template v-if="$slots.default" #default><slot /></template></GroupCard>
  <Popover v-else v-model:open="open" content-class="w-[22rem] p-0" :auto-focus="false">
    <Button v-if="icon" variant="ghost" size="xs" square icon="id-card" class="shrink-0" :aria-label="$t('app.person.howToReach', { name: person.name })" v-bind="$attrs" />
    <button v-else type="button" :class="['group/person min-w-0 max-w-full cursor-pointer rounded-sm text-left outline-offset-2', !$slots.default && 'inline-flex']" :title="$t('app.person.howToReach', { name: person.name })" v-bind="$attrs">
      <slot><PersonName :person="person" :size="size" class="group-hover/person:underline" /></slot>
    </button>
    <template #content>
      <div class="flex items-start gap-3 px-4 pt-4 pb-3">
        <PersonAvatar :person="person" :size="36" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ person.name }}</p>
          <p v-if="person.kind === 'agent' || card?.title || person.title" class="text-xs text-muted [overflow-wrap:anywhere]">{{ person.kind === "agent" ? $t("app.person.agent") : card?.title || person.title }}</p>
          <p v-if="card?.worksAt" class="text-xs text-muted [overflow-wrap:anywhere]">{{ card.worksAt }}</p>
        </div>
        <Spinner v-if="!card && !problem" :size="14" class="mt-1" />
      </div>
      <p v-if="problem" class="px-4 pb-4 text-xs text-muted">{{ problem }}</p>
      <template v-else-if="card">
        <p v-if="card.about" class="px-4 pb-3 text-xs text-ink-2 [overflow-wrap:anywhere]">{{ card.about }}</p>
        <p v-if="card.awayUntil" class="mx-4 mb-3 flex items-center gap-1.5 text-xs text-warning"><Icon name="calendar-clock" :size="13" />{{ $t("app.person.awayUntil", { date: formatDate(card.awayUntil, { day: "numeric", month: "long" }) }) }}</p>
        <p v-if="!card.active" class="px-4 pb-3 text-xs text-muted">{{ $t("app.person.noAccount") }}</p>
        <div v-if="reach" class="border-t border-line px-2 py-2">
          <p v-if="card.answersFor" class="px-2 pt-1 pb-1.5 text-xs text-muted">{{ $t("app.person.answersFor", { name: card.answersFor.name }) }}</p>
          <PersonReach :reach="reach" />
        </div>
        <CardSystems :systems="card.systems" @open="open = false" />
        <p v-if="card.groups.length" class="border-t border-line px-4 py-3 text-xs text-muted">{{ $t("app.person.inGroups", { groups: formatList(card.groups.map((g) => g.name)) }) }}</p>
        <NuxtLink :to="`/people/${person.id}`" class="flex items-center justify-between gap-2 rounded-b-[inherit] border-t border-line px-4 py-2.5 text-sm font-medium text-accent hover:bg-hover" @click="open = false">{{ $t("app.person.openProfile") }}<Icon name="chevron-right" :size="15" /></NuxtLink>
      </template>
    </template>
  </Popover>
</template>
