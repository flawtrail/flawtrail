<script setup lang="ts">
import { pieces } from "@flawtrail/i18n";

// A text with more in it than words. What is in <link>…</link> the slot of that name draws,
// wherever a language puts it. <strong> needs no slot.
const { text } = defineProps<{ text: string }>();
const slots = defineSlots<Record<string, (props: { text: string }) => unknown>>();
const parts = computed(() => pieces(text, ["strong", ...Object.keys(slots)]).map((p) => ({ name: "", ...p, text: p.text ?? "" })));
</script>

<template><template v-for="(p, i) in parts" :key="i"><template v-if="!p.name">{{ p.text }}</template><strong v-else-if="p.name === 'strong'">{{ p.text }}</strong><slot v-else :name="p.name" :text="p.text" /></template></template>
