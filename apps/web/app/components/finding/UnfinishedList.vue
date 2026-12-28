<script setup lang="ts">
import { NuxtLink } from "#components";
import { TextButton } from "@flawtrail/ui";

// What is left to write, line by line: the TODOs, and the sections that are empty.
// Clicking a line goes there.
export interface UnfinishedLine {
  where: string;
  /** The TODO as it is written; "" for an empty section. */
  text: string;
  /** Its address, when it is on another page. */
  to?: string;
}
const props = defineProps<{ items: UnfinishedLine[] }>();
const emit = defineEmits<{ go: [index: number] }>();

const FEW = 6;
const all = ref(false);
const shown = computed(() => (all.value ? props.items : props.items.slice(0, FEW)));
</script>

<template>
  <ul class="-mx-2">
    <li v-for="(x, i) in shown" :key="i">
      <component :is="x.to ? NuxtLink : 'button'" :to="x.to" :type="x.to ? undefined : 'button'" class="block w-full rounded-md px-2 py-1.5 text-left text-sm text-ink-2 hover:bg-hover hover:text-ink pointer-coarse:py-2.5" @click="emit('go', i)">
        <span :class="['line-clamp-2 [overflow-wrap:anywhere]', !x.text && 'text-muted']">{{ x.text || $t("findings.unfinished.empty") }}</span>
        <span class="block text-xs text-muted">{{ x.where }}</span>
      </component>
    </li>
    <li v-if="items.length > FEW && !all"><TextButton class="px-2 py-1.5" @click="all = true">{{ $t("findings.unfinished.all", { count: items.length }) }}</TextButton></li>
  </ul>
</template>
