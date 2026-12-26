<script setup lang="ts">
defineProps<{ groups: { title: string; links: { label: string; to: string }[] }[]; label?: string }>();
</script>

<template>
  <nav :aria-label="label" class="flex flex-col gap-6">
    <div v-for="g in groups" :key="g.title">
      <p class="text-sm font-semibold text-ink">{{ g.title }}</p>
      <ul class="mt-1.5 flex flex-col border-l border-line">
        <li v-for="l in g.links" :key="l.to">
          <NuxtLink :to="l.to" class="-ml-px block border-l border-transparent py-1 pl-3 text-sm text-muted hover:border-line-strong hover:text-ink" active-class="!border-accent font-medium !text-accent">{{ l.label }}</NuxtLink>
        </li>
      </ul>
    </div>
  </nav>
</template>
