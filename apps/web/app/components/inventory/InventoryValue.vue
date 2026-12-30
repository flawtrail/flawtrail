<script setup lang="ts">
// The value of a field, by what kind of field it is.
defineProps<{ fact: { type: string; value: unknown; unit: string } }>();
const list = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).map(String);
</script>

<template>
  <span v-if="fact.type === 'url'" class="inline-flex min-w-0 flex-col"><a v-for="u in list(fact.value)" :key="u" :href="u" target="_blank" rel="noopener noreferrer" class="sk-link truncate">{{ u.replace(/^https?:\/\//, "") }}</a></span>
  <span v-else-if="fact.type === 'ip' || fact.type === 'cidr' || fact.type === 'domain'" class="font-mono text-[0.78125rem]">{{ fieldText(fact.value) }}</span>
  <span v-else :class="fact.type === 'longtext' && 'whitespace-pre-line'">{{ fieldText(fact.value) }}<template v-if="fact.unit">{{ ` ${fact.unit}` }}</template></span>
</template>
