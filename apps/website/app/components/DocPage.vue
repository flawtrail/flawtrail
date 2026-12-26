<script setup lang="ts">
import type { TocLink } from "@nuxt/content";

// A page with much to read: what else there is on the left, the text, and what is in
// it on the right. On a phone both lists are folded up above the text.
defineProps<{ /** What the page is about, for the prompt that people copy. */ title: string; others: { title: string; links: { label: string; to: string }[] }[]; /** What the list of others is called. */ listed: string; sections?: TocLink[] }>();

const said = ref("");
async function copy(e: MouseEvent) {
  const code = (e.target as Element).closest("[data-copy]")?.previousElementSibling?.textContent;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code.trimEnd());
  } catch {
    return; // Not allowed. The text can be selected.
  }
  said.value = "Copied";
  setTimeout(() => (said.value = ""), 1800);
}
</script>

<template>
  <div class="site-wide grid gap-x-12 pb-24 pt-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:pt-12 xl:grid-cols-[13rem_minmax(0,1fr)_12.5rem]">
    <!-- The room around it is for the ring of what has the keyboard, which a scrolling box cuts off. -->
    <aside class="sk-scroll max-lg:mb-6 lg:sticky lg:top-23 lg:-m-1 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto lg:p-1">
      <details class="group rounded-xl border border-line bg-panel max-lg:open:pb-3 lg:hidden">
        <summary class="cursor-pointer px-4 py-3 text-body font-semibold text-ink">{{ listed }}</summary>
        <DocList class="px-4" :groups="others" />
      </details>
      <DocList class="max-lg:hidden" :groups="others" :label="listed" />
    </aside>

    <article class="min-w-0" @click="copy">
      <div class="flex flex-wrap gap-2 max-sm:mb-5 sm:float-right sm:ml-6 sm:mt-1.5"><DocCopy :title="title" /><slot name="tools" /></div>
      <slot />
      <p role="status" :class="['fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-bg transition-opacity', !said && 'pointer-events-none opacity-0']">{{ said }}</p>
    </article>

    <nav v-if="sections?.length" aria-label="On this page" class="sk-scroll max-xl:hidden xl:sticky xl:top-23 xl:-m-1 xl:max-h-[calc(100dvh-7rem)] xl:self-start xl:overflow-y-auto xl:p-1">
      <p class="text-sm font-semibold text-ink">On this page</p>
      <ul class="mt-2 flex flex-col gap-1.5 text-sm">
        <li v-for="s in sections" :key="s.id"><a :href="`#${s.id}`" class="block text-muted hover:text-ink">{{ s.text }}</a></li>
      </ul>
    </nav>
  </div>
</template>
