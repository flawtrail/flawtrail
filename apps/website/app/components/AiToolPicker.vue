<script setup lang="ts">
const at = ref(0);
const tool = computed(() => AI_TOOLS[at.value]!);
</script>

<template>
  <div>
    <div role="group" aria-label="Your AI tool" class="flex flex-wrap gap-2">
      <button
        v-for="(t, i) in AI_TOOLS"
        :key="t.name"
        type="button"
        :aria-pressed="i === at"
        :class="['flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium', i === at ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-panel text-ink-2 hover:border-line-strong hover:text-ink']"
        @click="at = i"
      >
        <BrandLogo :name="t.logo" size="17" :class="t.colour" aria-hidden="true" />{{ t.name }}
      </button>
    </div>
    <!-- As high as the longest, so that the page stays where it is. -->
    <div class="mt-4 min-h-[13.5rem]" aria-live="polite">
      <CommandBlock :key="tool.name" :code="tool.code" :label="`how to connect ${tool.name}`" />
      <p class="mt-3 max-w-[60ch] text-body text-ink-2">{{ tool.says }} <NuxtLink :to="`/docs/agents#${tool.at}`" class="site-link">More about {{ tool.name }}</NuxtLink></p>
    </div>
  </div>
</template>
