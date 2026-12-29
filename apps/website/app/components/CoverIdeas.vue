<script setup lang="ts">
import { SITE } from "#about";

// Three quick covers in the name and colour of whoever reads this. The one they like
// goes into a letter in their own mail app: nothing goes anywhere before they send it.
const NOBODY = "Nordlys";
const typed = ref("");
const colour = ref(COLOURS[0]!.hex);
const liked = ref(IDEAS[0]!.id);
const name = computed(() => typed.value.trim() || NOBODY);
const initial = computed(() => [...name.value][0]!.toLocaleUpperCase("en"));
const ink = computed(() => inkOn(colour.value));
const dark = computed(() => mixed(colour.value, "#0c0c14", 0.72));
const bright = computed(() => (inkOn(colour.value) === "#ffffff" ? mixed(colour.value, "#ffffff", 0.32) : colour.value));
const named = computed(() => squares(name.value));
const lines = computed(() => Array.from({ length: named.value.across }, (_, n) => (n + 1) * named.value.cell).map((at, n, all) => `M0 ${at}H210${n < all.length - 1 ? `M${at} 0V210` : ""}`).join(""));
const BARS = stripes();
const own = computed(() => !COLOURS.some((c) => c.hex === colour.value));
/** A long name still fits on a line of the page. */
const size = computed(() => Math.min(17, 260 / name.value.length));

const letter = computed(() =>
  writeTo(
    "A report template made for us",
    `Our name: ${typed.value.trim()}\nOur colour: ${colour.value}\nThe cover we liked best: ${IDEAS.find((i) => i.id === liked.value)!.title}\n\nWhere you can see what we look like (website or brand guide):\n\nWho reads our reports, and what they often ask about:\n\nWhich languages we write in:\n\nWhen we need it:\n`,
  ),
);
</script>

<template>
  <div class="rounded-2xl border border-line bg-panel shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] dark:shadow-none">
    <div class="grid grid-cols-1 gap-x-10 gap-y-6 px-6 pb-8 pt-7 sm:px-10 sm:pt-9 md:grid-cols-[minmax(0,1fr)_20rem] md:items-end">
      <label class="block">
        <span class="text-body text-ink-2">What is your company called?</span>
        <input v-model="typed" :placeholder="NOBODY" maxlength="24" autocomplete="organization" spellcheck="false" class="name mt-1 w-full border-b-2 border-(--sk-edge) bg-transparent pb-1.5 text-ink outline-none placeholder:text-muted/70 focus:border-accent" />
      </label>
      <fieldset>
        <legend class="text-body text-ink-2">And its colour?</legend>
        <div class="mt-3 grid max-w-80 grid-cols-7 gap-2 sm:gap-2.5">
          <label v-for="c in COLOURS" :key="c.hex" class="swatch" :style="{ background: c.hex }" :title="c.name"><input v-model="colour" type="radio" name="colour" :value="c.hex" class="site-over" /><span class="sr-only">{{ c.name }}</span></label>
          <ColorPicker v-model="colour" label="Another colour" placement="bottom-end"><button type="button" class="swatch other" :class="own && 'on'" :style="own ? { background: colour } : undefined" title="Another colour" /></ColorPicker>
        </div>
      </fieldset>
    </div>

    <div class="border-t border-line px-6 pb-9 pt-8 sm:px-10">
      <div role="radiogroup" aria-label="Which cover do you like best?" class="ideas">
        <label v-for="i in IDEAS" :key="i.id" class="idea">
          <span class="sheet">
            <svg viewBox="0 0 210 297" class="block h-auto w-full" aria-hidden="true">
              <template v-if="i.id === 'initial'">
                <rect width="210" height="297" :fill="colour" />
                <text x="108" y="279" text-anchor="middle" font-size="340" font-weight="800" letter-spacing="0" :fill="ink" opacity="0.17">{{ initial }}</text>
                <text x="16" y="28" :font-size="Math.min(9, size)" font-weight="750" :fill="ink">{{ name }}</text>
                <text x="16" y="222" font-size="19" font-weight="780" :fill="ink">Penetration test</text>
                <text x="16" y="238" font-size="11" font-weight="500" :fill="ink">Customer portal</text>
                <text x="16" y="280" font-size="7" font-weight="500" :fill="ink">Version 1.0, January 2027</text>
              </template>
              <template v-else-if="i.id === 'stripes'">
                <rect width="210" height="297" fill="#ffffff" />
                <rect v-for="s in BARS" :key="s.x" :x="s.x" y="0" :width="s.width" :height="s.height" :fill="colour" :opacity="s.fixed ? 0.45 : 1" />
                <text x="16" y="223" :font-size="size" font-weight="800" fill="#14141a">{{ name }}</text>
                <text x="16" y="239" font-size="11" font-weight="550" fill="#14141a">Penetration test of the customer portal</text>
                <text x="16" y="280" font-size="7" font-weight="500" fill="#55555f">Version 1.0, January 2027</text>
              </template>
              <template v-else>
                <rect width="210" height="297" :fill="dark" />
                <path :d="lines" stroke="#ffffff" stroke-opacity="0.14" stroke-width="0.6" />
                <text v-for="l in named.letters" :key="`${l.x}-${l.y}`" :x="l.x + named.cell / 2" :y="l.y + named.cell * 0.77" text-anchor="middle" :font-size="named.cell * 0.76" font-weight="800" fill="#ffffff">{{ l.letter }}</text>
                <circle v-for="d in named.dots" :key="`d${d.x}-${d.y}`" :cx="d.x + named.cell / 2" :cy="d.y + named.cell / 2" :r="d.r" :fill="d.fixed ? 'none' : bright" :stroke="bright" stroke-width="1.6" />
                <text x="16" y="238" font-size="19" font-weight="780" fill="#ffffff">Penetration test</text>
                <text x="16" y="253" font-size="11" font-weight="500" fill="#ffffff">Customer portal</text>
                <text x="16" y="280" font-size="7" font-weight="500" fill="#ffffff" opacity="0.8">Version 1.0, January 2027</text>
              </template>
            </svg>
          </span>
          <span class="mt-4 flex items-start gap-2.5">
            <input v-model="liked" type="radio" name="cover" :value="i.id" class="pick mt-1.5" />
            <span><span class="site-h3 block">{{ i.title }}</span><span class="mt-1 block text-body text-ink-2">{{ i.text }}</span></span>
          </span>
        </label>
      </div>
    </div>

    <div class="grid border-t border-line md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div class="px-6 py-7 sm:px-10 sm:py-9">
        <h2 class="site-h3">These took a second. Yours takes longer.</h2>
        <p class="mt-2 max-w-[52ch] text-body text-ink-2">All three come with {{ SITE.name }} for free, as the themes Stripes, Monogram and Mosaic. But they only know your name and a colour. For one of your own we look at your brand first, and at who opens your reports: the management, the developers, or somebody who has to sign for it.</p>
      </div>
      <div class="border-line px-6 pb-8 pt-7 max-md:border-t sm:px-10 sm:py-9 md:border-l">
        <p class="flex items-baseline gap-x-2.5 text-lead text-ink-2">from <span class="font-display text-[3.25rem] font-extrabold leading-none tracking-[-0.05em] text-ink">{{ euros(PRICES.template) }}</span></p>
        <p class="mt-3 text-sm text-muted">Paid once, without VAT. You get the exact price before we start.</p>
        <div class="mt-6"><GoTo :to="letter" variant="primary">Send us the one you like</GoTo></div>
        <p class="mt-3 text-sm text-muted">Opens your mail app. Never send us a real report, please.</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.name { font-family: var(--sk-font-display); font-size: clamp(1.75rem, 1.2rem + 2.4vw, 3rem); font-weight: 780; line-height: 1.2; letter-spacing: -0.04em; }
.swatch { position: relative; display: block; min-width: 1.5rem; aspect-ratio: 1; overflow: hidden; border-radius: 50%; border: 1px solid rgb(127 127 150 / 0.35); cursor: pointer; }
.swatch:has(:checked), .swatch.on { outline: 2px solid var(--sk-ink); outline-offset: 2px; }
.swatch:has(:focus-visible), .swatch:focus-visible { outline: 2px solid var(--sk-focus); outline-offset: 3px; }
/* With the colours of the system, these keep theirs: they are what is chosen here. */
@media (forced-colors: active) {
  .swatch { forced-color-adjust: none; border-color: CanvasText; }
  .swatch:has(:checked), .swatch.on { outline-color: CanvasText; }
  .swatch:has(:focus-visible) { outline-color: Highlight; }
}
.other { background: conic-gradient(#e0483e, #e8b429, #3aa564, #2f80d0, #7a4fd6, #e0483e); }

.ideas { display: grid; gap: 2rem 2.25rem; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.idea { display: block; cursor: pointer; }
.sheet { display: block; overflow: hidden; border-radius: 2px; box-shadow: 0 2px 4px rgb(21 27 60 / 0.08), 0 30px 60px -30px rgb(21 27 60 / 0.45); outline: 1px solid rgb(0 0 0 / 0.1); }
.idea:has(:checked) .sheet { outline: 2px solid var(--sk-accent); outline-offset: 5px; }
.pick { width: 1.05rem; height: 1.05rem; flex: none; accent-color: var(--sk-accent); }
svg text { font-family: var(--sk-font-display); letter-spacing: -0.04em; }
/* On a phone they lie beside each other, to be pushed aside with a thumb. */
@media (max-width: 47.99rem) {
  .ideas { grid-template-columns: repeat(3, min(15.5rem, 72vw)); gap: 1.5rem; margin-inline: -1.5rem; padding: 0.5rem 1.5rem 0.75rem; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: 1.5rem; }
  .idea { scroll-snap-align: start; }
}
</style>
