<script setup lang="ts">
// The way to a finding from a page of the inventory. It is only there when they may see the finding.
defineProps<{ finding: { id: string; ref: string | null; title: string; engagement: { id: string } } }>();
</script>

<template>
  <NuxtLink :to="`/engagements/${finding.engagement.id}/findings/${finding.id}`" class="text-ink hover:underline"><span v-if="finding.ref" class="mr-2 font-mono text-[0.78125rem]">{{ finding.ref }}</span>{{ finding.title }}</NuxtLink>
</template>
