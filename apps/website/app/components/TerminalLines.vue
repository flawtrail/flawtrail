<script setup lang="ts">
/** Commands and their answers, as in a terminal: dark on a light page too. */
defineProps<{ steps: Step[]; /** What is in it, for people who can't see it. */ label: string }>();
</script>

<template>
  <div class="dark bg-bg text-ink-2">
    <pre class="sk-scroll h-full overflow-x-auto px-5 py-5 font-mono text-[0.8125rem] leading-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent" tabindex="0" role="region" :aria-label="label"><code class="block w-max min-w-full"><template v-for="s in steps" :key="s.typed"><span class="block text-ink"><span class="select-none text-accent" aria-hidden="true">$ </span>{{ s.typed }}</span><span class="block">{{ s.answer }}</span></template></code></pre>
  </div>
</template>
