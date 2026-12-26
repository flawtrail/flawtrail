<script setup lang="ts">
import { SITE } from "#about";

// A page of nothing but text, such as an agreement: what is in it on the right, and
// headings somebody can point at.
const say = useSay();
defineProps<{ title: string; sections: { id: string; text: string }[]; /** An agreement. It says that it is a draft until site.ts knows from when it holds. */ agreement?: boolean }>();
</script>

<template>
  <div class="site-wide grid gap-x-16 pb-24 pt-12 lg:grid-cols-[minmax(0,1fr)_14rem] lg:pb-32 lg:pt-20">
    <article class="site-text min-w-0">
      <h1 class="!text-[clamp(2.375rem,1.35rem+3.2vw,3.5rem)]">{{ title }}</h1>
      <p v-if="agreement && SITE.agreedFrom" class="text-muted">In force from {{ SITE.agreedFrom }}.</p>
      <p v-else-if="agreement" class="rounded-lg bg-warning-soft px-4 py-3 !text-ink"><strong>This is a draft.</strong> Nobody has agreed to it yet, and it may still change.</p>
      <slot />
    </article>
    <nav :aria-label="say('On this page', 'På denne siden')" class="max-lg:hidden lg:sticky lg:top-23 lg:self-start">
      <p class="text-sm font-semibold text-ink">{{ say("On this page", "På denne siden") }}</p>
      <ul class="mt-2 flex flex-col gap-1.5 text-sm">
        <li v-for="s in sections" :key="s.id"><a :href="`#${s.id}`" class="block text-muted hover:text-ink">{{ s.text }}</a></li>
      </ul>
    </nav>
  </div>
</template>
