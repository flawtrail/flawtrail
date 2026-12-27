<script setup lang="ts">
/** A feature with its name, what it is good for, and what it looks like above that. */
defineProps<{ to: string; label: string; says: string; picture?: { name: string; alt: string; focus?: string }; /** The one that a part of the page begins with. */ large?: boolean }>();
</script>

<template>
  <div>
    <slot><LazyAppPicture v-if="picture" hydrate-never v-bind="picture" :plain="!large" /></slot>
    <h3 :class="['mt-5', large ? 'font-display text-2xl font-[760] tracking-[-0.03em] text-ink' : 'site-h3']"><NuxtLink :to="to" class="underline decoration-line-strong decoration-1 underline-offset-[5px] hover:text-accent hover:decoration-accent">{{ label }}</NuxtLink></h3>
    <p :class="['mt-1.5 max-w-[56ch] text-ink-2', large ? 'text-lead' : 'text-body']">{{ says }}</p>
  </div>
</template>
