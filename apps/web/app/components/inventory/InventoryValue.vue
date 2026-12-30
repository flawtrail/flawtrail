<script setup lang="ts">
import { countryName } from "@flawtrail/core/inventory";

// The value of a field, by what kind of field it is. With `to`, each value leads to the other assets that have it.
const props = defineProps<{ fact: { key?: string; type: string; value: unknown; unit: string }; name?: string; to?: (value: string) => string | null }>();
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);
const LINKED = ["text", "select", "multiselect", "boolean", "number", "ip", "cidr", "domain"];
const linked = computed(() => !!props.to && LINKED.includes(props.fact.type) && fieldText(props.fact.value) !== "");
/** NO is Norway for whoever reads it. */
const say = (v: unknown) => (props.fact.key === "country" ? countryName(fieldText(v), appLocale()) : fieldText(v));
const mono = computed(() => ["ip", "cidr", "domain"].includes(props.fact.type));
</script>

<template>
  <span v-if="fact.type === 'url'" class="inline-flex min-w-0 flex-col"><a v-for="u in list(fact.value).map(String)" :key="u" :href="u" target="_blank" rel="noopener noreferrer" class="sk-link truncate">{{ u.replace(/^https?:\/\//, "") }}</a></span>
  <span v-else-if="linked" :class="['inline-flex flex-wrap gap-x-3', mono && 'font-mono text-[0.78125rem]']"><SameValue v-for="v in list(fact.value)" :key="String(v)" :to="to!(String(v))" :what="name ?? ''">{{ say(v) }}<template v-if="fact.unit">{{ ` ${fact.unit}` }}</template></SameValue></span>
  <span v-else-if="mono" class="font-mono text-[0.78125rem]">{{ fieldText(fact.value) }}</span>
  <span v-else :class="fact.type === 'longtext' && 'whitespace-pre-line'">{{ say(fact.value) }}<template v-if="fact.unit">{{ ` ${fact.unit}` }}</template></span>
</template>
