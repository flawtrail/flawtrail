<script setup lang="ts">
// A widget that is a list of findings, or says why there is none.
defineProps<{ title: string; about?: string; to?: string; items: WidgetOf<"deadlines">; meta: "due" | "released" | "risk"; empty?: string }>();
</script>

<template>
  <HomeCard :title="title" :about="about" :to="to">
    <HomeFindingList v-if="items.length" :items="items" :meta="meta" />
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ empty }}</p>
  </HomeCard>
</template>
