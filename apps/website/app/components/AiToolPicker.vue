<script setup lang="ts">
const at = ref(0);
const tool = computed(() => AI_TOOLS[at.value]!);
</script>

<template>
  <div>
    <LogoPick v-model="at" label="Your AI tool" :items="AI_TOOLS" />
    <!-- As high as the longest, so that the page stays where it is. -->
    <div class="mt-4 min-h-[13.5rem]" aria-live="polite">
      <CommandBlock :key="tool.name" :code="tool.code" :label="`how to connect ${tool.name}`" />
      <p class="mt-3 max-w-[60ch] text-body text-ink-2">{{ tool.says }} <NuxtLink :to="`/docs/agents#${tool.at}`" class="site-link">More about {{ tool.name }}</NuxtLink></p>
    </div>
  </div>
</template>
