<script setup lang="ts">
import { PLUGIN_PERMISSIONS } from "@flawtrail/plugin-kit/permissions";

// What a plugin should do, as a sentence with blanks. It becomes a letter in the mail
// app of whoever reads this: nothing goes anywhere before they send it.
const wish = reactive({ when: WHEN[0]!.id, does: DOES[0]!.id, where: "" });
const made = computed(() => wishOf(wish));
const usual = computed(() => DOES.find((d) => d.id === wish.does)!.where);
const letter = computed(() =>
  writeTo("A plugin made for us", `${made.value.sentence}\n\nWhat the other system is, and where its API is described:\n\nWhat else the plugin should do:\n\nWhen we need it:\n\nMay it be open source (often cheaper), and may you name us as the ones who paid for it:\n`),
);
const choices = (of: { id: string; says: string }[]) => of.map((o) => ({ value: o.id, label: o.says }));
</script>

<template>
  <div class="rounded-2xl border border-line bg-panel shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] dark:shadow-none">
    <p class="wish px-6 pb-9 pt-8 sm:px-10 sm:pb-12 sm:pt-11">
      When{{ " " }}
      <span class="held"><Select v-model="wish.when" variant="words" aria-label="When it does something" :options="choices(WHEN)" />,</span>{{ " " }}
      <Select v-model="wish.does" variant="words" aria-label="What it does" :options="choices(DOES)" />{{ " " }}
      <span class="held"><span class="sk-words blank"><span class="invisible">{{ wish.where || usual }}</span><input v-model="wish.where" :placeholder="usual" aria-label="Which system" maxlength="40" autocomplete="off" spellcheck="false" /></span>.</span>
    </p>
    <div class="grid border-t border-line md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div class="px-6 py-7 sm:px-10 sm:py-9">
        <h2 class="site-h3">What it would ask for when you install it</h2>
        <div aria-live="polite">
          <ul class="mt-2.5 list-disc pl-5 text-body text-ink-2 marker:text-line-strong"><li v-for="n in made.needs" :key="n">{{ PLUGIN_PERMISSIONS[n] }}</li></ul>
          <p class="mt-2.5 text-body text-ink-2 [overflow-wrap:anywhere]">It may reach {{ made.place }}, and nothing else outside.</p>
        </div>
      </div>
      <div class="border-line px-6 pb-8 pt-7 max-md:border-t sm:px-10 sm:py-9 md:border-l">
        <p class="flex items-baseline gap-x-2.5 text-lead text-ink-2">from <span class="font-display text-[3.25rem] font-extrabold leading-none tracking-[-0.05em] text-ink">{{ euros(PRICES.plugin) }}</span></p>
        <p class="mt-3 text-sm text-muted">Paid once, without VAT. You get the exact price before we start. It is often lower if the plugin may be <a href="#open-source" class="site-link">open source</a>.</p>
        <div class="mt-6"><GoTo :to="letter" variant="primary">Send us this sentence</GoTo></div>
        <p class="mt-3 text-sm text-muted">Opens your mail app. No real findings, please.</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wish {
  font-family: var(--sk-font-display);
  font-size: clamp(1.5rem, 1rem + 2.3vw, 2.75rem);
  font-weight: 760;
  line-height: 1.5;
  letter-spacing: -0.035em;
  color: var(--sk-ink);
}
/* The comma stays with the words before it. */
.held { white-space: nowrap; }
.held :deep(.sk-words) { max-width: calc(100% - 0.4em); }
.blank { position: relative; cursor: text; }
.blank:has(:focus-visible) { outline: 2px solid var(--sk-focus); outline-offset: 3px; }
.blank .invisible { display: block; overflow: clip; white-space: pre; }
.blank input { position: absolute; inset: 0; width: 100%; background: none; color: inherit; font: inherit; letter-spacing: inherit; outline: none; }
.blank input::placeholder { color: inherit; opacity: 1; }
</style>
