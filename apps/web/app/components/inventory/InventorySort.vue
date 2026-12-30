<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A column's heading that sorts by it. Pressed again it turns the order round.
defineProps<{ sort: string; now: string; dir: "asc" | "desc" }>();
defineEmits<{ sort: [key: string] }>();
</script>

<template>
  <button type="button" :class="['-mx-1 inline-flex max-w-full items-center gap-1 rounded-xs px-1 py-1 hover:text-ink', now === sort && 'text-ink']" @click="$emit('sort', sort)">
    <span class="truncate"><slot /></span><Icon v-if="now === sort" :name="dir === 'asc' ? 'arrow-up' : 'arrow-down'" :size="12" />
  </button>
</template>
