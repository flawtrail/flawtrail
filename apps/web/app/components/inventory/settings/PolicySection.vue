<script setup lang="ts">
import { Icon, TextButton } from "@flawtrail/ui";
import type { PolicyPart } from "@flawtrail/core/inventory";

// One part of the inventory's settings, with whether it is the usual one or this customer's own. For everybody it says
// which customers have it different, because a change here doesn't reach those.
const props = defineProps<{ part: PolicyPart; title: string; description?: string }>();
const { data, draft, customer, link } = useInventorySettings();
const own = computed(() => !sameSetting(draft.value[props.part], data.value.usual[props.part]));
const others = computed(() => (customer.value ? [] : data.value.customers.filter((c) => c.own.includes(props.part))));
const back = () => (draft.value = { ...draft.value, [props.part]: partsOf({ ...data.value.usual })[props.part] });
</script>

<template>
  <SettingsSection :title="title" :description="description">
    <div v-if="customer" class="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-sm" aria-live="polite">
      <span :class="['inline-flex items-center gap-1.5', own ? 'font-medium text-ink' : 'text-muted']"><Icon :name="own ? 'building-2' : 'equal'" :size="14" class="shrink-0" />{{ own ? $t("inventory.settings.own", { customer: customer.name }) : $t("inventory.settings.usual") }}</span>
      <TextButton v-if="own" @click="back">{{ $t("inventory.settings.toUsual") }}</TextButton>
    </div>
    <p v-else-if="others.length" class="text-sm text-muted">
      {{ $t("inventory.settings.differs", { count: others.length }) }}
      <template v-for="(c, i) in others.slice(0, 5)" :key="c.id"><NuxtLink :to="link(c.id)" class="sk-link">{{ c.name }}</NuxtLink>{{ i < Math.min(others.length, 5) - 1 ? ", " : "" }}</template>
      <template v-if="others.length > 5"> {{ $t("inventory.settings.andMore", { count: others.length - 5 }) }}</template>
    </p>
    <slot />
  </SettingsSection>
</template>
