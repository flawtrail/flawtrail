<script setup lang="ts">
// One subject on a form: a card as wide as the page, with what it is about on the left and the
// fields beside it, at a length that is still easy to read. Where the card is narrow they are
// below each other. Every form uses it, so the edges line up from card to card and page to page.
defineProps<{
  title: string;
  description?: string;
  /** The title above, and the content as wide as the card. */
  stacked?: boolean;
}>();
</script>

<template>
  <section class="sk-card @container/section mb-5 p-5 sm:p-6">
    <div :class="['grid gap-x-10 gap-y-4', !stacked && '@[44rem]/section:grid-cols-[clamp(13rem,28%,24rem)_minmax(0,1fr)]']">
      <header>
        <h2 class="sk-card-title">{{ title }}</h2>
        <p v-if="description" class="mt-1 text-xs leading-relaxed text-muted">{{ description }}</p>
      </header>
      <div :class="['@container/fields flex min-w-0 flex-col gap-4', !stacked && 'max-w-3xl @[90rem]/section:max-w-4xl']"><slot /></div>
    </div>
  </section>
</template>
