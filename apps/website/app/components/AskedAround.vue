<script setup lang="ts">
import { ASKED } from "#site/utils/asked";

// Questions around a test, and one large picture that changes with the one that is
// chosen. The choosing is the browser's own: radio buttons and CSS, also without
// JavaScript. On a phone the answer opens under its question.
const t = useTexts("home");
const { language } = useLanguage();
const id = useId();

/** On a phone the answer before it closes, and what was pressed can end up above the screen. */
const keep = (e: Event) => (e.target as Element).closest("[data-asked]")?.scrollIntoView({ block: "nearest" });
</script>

<template>
  <fieldset class="min-w-0">
    <legend class="sr-only">{{ t("around.title") }}</legend>
    <div class="grid items-start gap-x-12 max-lg:border-t max-lg:border-line lg:grid-cols-[minmax(0,9fr)_minmax(0,4fr)] lg:[grid-template-rows:repeat(var(--asked),auto)_1fr]" :style="{ '--asked': ASKED.length }" @change="keep">
      <div v-for="(a, i) in ASKED" :key="a.name" class="group/asked contents">
        <h3 data-asked class="scroll-mt-20 max-lg:border-b max-lg:border-line max-lg:has-checked:border-transparent lg:col-start-2 lg:[grid-row:var(--row)]" :style="{ '--row': i + 1 }">
          <label class="relative flex cursor-pointer gap-3.5 rounded-lg py-3 text-ink-2 hover:text-ink has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent lg:px-3">
            <input :id="`${id}-${i}`" type="radio" :name="id" :checked="!i" class="site-over peer" :aria-describedby="`${id}-${i}-answer`" />
            <span class="mt-[0.3125rem] size-4 shrink-0 rounded-full border-2 border-(--sk-edge) transition-[border-width,border-color] duration-150 peer-checked:border-[5px] peer-checked:border-accent motion-reduce:transition-none" aria-hidden="true" />
            <span>
              <span class="block font-display text-[1.125rem] font-[680] leading-snug tracking-[-0.022em] text-balance">{{ t(`around.asked.${a.name}.ask`) }}</span>
              <span class="mt-0.5 block text-sm font-normal text-muted">{{ t(`around.asked.${a.name}.who`) }}</span>
            </span>
          </label>
        </h3>
        <div class="hidden pb-8 pt-1 group-has-checked/asked:block max-lg:border-b max-lg:border-line lg:col-start-1 lg:pb-0 lg:pt-0 lg:[grid-row:1/-1]">
          <AppPicture :name="pictureIn(language.code, a.name)" :alt="t(`around.asked.${a.name}.picture`)" :focus="a.focus" />
          <!-- As high as the longest, so that the page stays where it is. -->
          <div class="mt-5 lg:min-h-[6.5rem]">
            <p :id="`${id}-${i}-answer`" class="max-w-[68ch] text-body text-ink-2">{{ t(`around.asked.${a.name}.answer`) }}</p>
            <p class="mt-2"><NuxtLink :to="a.to" class="site-link text-body">{{ t(`around.asked.${a.name}.more`) }}</NuxtLink></p>
          </div>
        </div>
      </div>
    </div>
  </fieldset>
</template>
