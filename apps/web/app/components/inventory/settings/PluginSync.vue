<script setup lang="ts">
import { NuxtLink } from "#components";
import { Field, Select } from "@flawtrail/ui";

// How often a plugin looks by itself. What a sync costs, and starting the first one, is on the plugin's own page.
defineProps<{ /** For a link to its page, from elsewhere. */ plugin?: string }>();
const minutes = defineModel<number>({ required: true });
const { can } = useMe();
const HOUR = 60;
const DAY = 24 * HOUR;
const words = (n: number) => (!n ? $t("inventory.plugins.never") : n % DAY === 0 ? $t("inventory.plugins.days", { count: n / DAY }) : n % HOUR === 0 ? $t("inventory.plugins.hours", { count: n / HOUR }) : $t("inventory.plugins.minutes", { count: n }));
const options = computed(() => [...new Set([0, HOUR, 6 * HOUR, DAY, 7 * DAY, 30 * DAY, minutes.value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: words(n) })));
const chosen = computed({ get: () => String(minutes.value), set: (v) => (minutes.value = Number(v)) });
</script>

<template>
  <Field :label="$t('inventory.plugins.often')" :help="$t('inventory.plugins.oftenHelp')">
    <Select v-model="chosen" :aria-label="$t('inventory.plugins.often')" :options="options" class="max-w-64" />
    <NuxtLink v-if="plugin && can('plugins.manage')" :to="`/settings/plugins/${plugin}`" class="sk-link self-start text-sm">{{ $t("inventory.plugins.page") }}</NuxtLink>
  </Field>
</template>
