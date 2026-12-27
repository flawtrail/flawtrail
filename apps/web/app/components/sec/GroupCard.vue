<script setup lang="ts">
import { Button, Popover, Spinner } from "@flawtrail/ui";

// Who is in a group, behind its name. PersonCard.vue uses it for a group.
const props = defineProps<{ group: { id: string; name: string }; size?: number; icon?: boolean }>();
defineSlots<{ default?: () => unknown }>();
defineOptions({ inheritAttrs: false });

interface Card {
  about: string;
  customer: { name: string } | null;
  members: { id: string; name: string; title: string }[];
  systems: { id: string; key: string; name: string }[];
}
const open = ref(false);
const card = ref<Card | null>(null);
const problem = ref("");
watch(open, async (now) => {
  if (!now) return;
  problem.value = "";
  try {
    card.value = await $fetch<Card>(`/api/groups/${props.group.id}`);
  } catch (e) {
    problem.value = errorMessage(e);
  }
});
</script>

<template>
  <Popover v-model:open="open" content-class="w-[22rem] p-0" :auto-focus="false">
    <Button v-if="icon" variant="ghost" size="xs" square icon="id-card" class="shrink-0" :aria-label="$t('app.person.whoIsIn', { name: group.name })" v-bind="$attrs" />
    <button v-else type="button" :class="['group/person min-w-0 max-w-full cursor-pointer rounded-sm text-left outline-offset-2', !$slots.default && 'inline-flex']" :title="$t('app.person.whoIsIn', { name: group.name })" v-bind="$attrs">
      <slot><PersonName :person="{ ...group, kind: 'group' }" :size="size" class="group-hover/person:underline" /></slot>
    </button>
    <template #content>
      <div class="flex items-start gap-3 px-4 pt-4 pb-3">
        <PersonAvatar :person="{ name: group.name, kind: 'group' }" :size="36" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ group.name }}</p>
          <p class="text-xs text-muted">{{ card ? $t("app.person.groupWith", { count: card.members.length }) : $t("app.person.group") }}</p>
          <p v-if="card?.customer" class="text-xs text-muted [overflow-wrap:anywhere]">{{ card.customer.name }}</p>
        </div>
        <Spinner v-if="!card && !problem" :size="14" class="mt-1" />
      </div>
      <p v-if="problem" class="px-4 pb-4 text-xs text-muted">{{ problem }}</p>
      <template v-else-if="card">
        <p v-if="card.about" class="px-4 pb-3 text-xs text-ink-2 [overflow-wrap:anywhere]">{{ card.about }}</p>
        <ul v-if="card.members.length" class="sk-scroll max-h-56 overflow-y-auto border-t border-line px-2 py-2">
          <li v-for="m in card.members" :key="m.id">
            <NuxtLink :to="`/people/${m.id}`" class="flex min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-hover" @click="open = false">
              <PersonAvatar :person="m" :size="22" />
              <span class="min-w-0"><span class="block truncate text-sm text-ink-2">{{ m.name }}</span><span v-if="m.title" class="block truncate text-xs text-muted">{{ m.title }}</span></span>
            </NuxtLink>
          </li>
        </ul>
        <p v-else class="border-t border-line px-4 py-3 text-xs text-muted">{{ $t("app.person.nobodyInGroup") }}</p>
        <CardSystems :systems="card.systems" @open="open = false" />
      </template>
    </template>
  </Popover>
</template>
