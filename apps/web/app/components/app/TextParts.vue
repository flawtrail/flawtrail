<script setup lang="ts">
import { fill, pieces, type TextKey, type Values } from "@flawtrail/i18n";

// A text with more in it than words. What <link>…</link> or {{name}} is in the text,
// the slot of that name draws, wherever a language puts it:
//
//   <TextParts text="account.signIn.help">
//     <template #link="{ text }"><NuxtLink to="/docs">{{ text }}</NuxtLink></template>
//   </TextParts>
//
// The other values go in `values`, as with $t.
const props = defineProps<{ text: TextKey; values?: Values }>();
const slots = defineSlots<Record<string, (props: { text: string }) => unknown>>();

const parts = computed(() => {
  const count = props.values?.count;
  // Cut up before the values are in, so what somebody has written can't be markup.
  return pieces($t(props.text, count === undefined ? {} : { count }), Object.keys(slots)).map((p) => ({ name: "", ...p, text: fill(p.text ?? "", props.values, formatNumber) }));
});
</script>

<template><template v-for="(p, i) in parts" :key="i"><slot v-if="p.name" :name="p.name" :text="p.text" /><template v-else>{{ p.text }}</template></template></template>
