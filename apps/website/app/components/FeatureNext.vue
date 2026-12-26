<script setup lang="ts">
/** At the end of a page about a feature: the one after it. */
const at = FEATURES.findIndex((f) => f.to === useRoute().path.replace(/\/$/, ""));
const next = FEATURES[at + 1];
</script>

<template>
  <section class="border-t border-line">
    <div class="site-wide flex flex-wrap items-end justify-between gap-6 py-14 lg:py-20">
      <NuxtLink v-if="next" :to="next.to" class="group">
        <span class="text-body text-muted">What happens next</span>
        <span class="site-h2 mt-1 block group-hover:text-accent">{{ next.label }}</span>
        <span class="mt-2 block max-w-[52ch] text-body text-ink-2">{{ next.says }}</span>
      </NuxtLink>
      <div class="flex flex-wrap gap-3">
        <GoTo to="/self-host" variant="primary">Run it yourself</GoTo>
        <GoTo to="/features">All features</GoTo>
      </div>
    </div>
  </section>
</template>
