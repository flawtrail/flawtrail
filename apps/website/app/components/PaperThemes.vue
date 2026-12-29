<script setup lang="ts">
// The same report under every theme: real pages, drawn by scripts/pictures.ts.
const { first = "perimeter" } = defineProps<{ /** The one it begins with. */ first?: (typeof PAPER_THEMES)[number]["key"] }>();
const t = useTexts("themes");
const chosen = ref<string>(first);
const theme = computed(() => PAPER_THEMES.find((p) => p.key === chosen.value)!);
const picture = (of: string, sheet: string) => `/pictures/paper-${of}-${sheet}.webp`;
// The build only sees the theme it begins with, so it is asked for the pictures of the others.
const sizesOf = usePictureSizes();
if (import.meta.prerender) for (const p of PAPER_THEMES) for (const s of SHEETS) sizesOf(picture(p.key, s.key), PAPER.width);
</script>

<template>
  <div>
    <div class="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14">
      <div><slot /></div>
      <div class="grid grid-cols-2 gap-3 sm:gap-6">
        <button v-for="(s, i) in SHEETS" :key="s.key" type="button" data-enlarge :aria-label="t('enlarge', { sheet: t(`sheets.${s.key}`), theme: theme.name })" :class="['block cursor-zoom-in aspect-[210/297] overflow-hidden rounded-sm bg-white shadow-[0_2px_4px_rgb(21_27_60/0.08),0_30px_60px_-30px_rgb(21_27_60/0.45)] ring-1 ring-black/10', i === 1 && 'translate-y-4 sm:translate-y-8']">
          <SizedImage :src="picture(theme.key, s.key)" :alt="t('picture', { sheet: t(`sheets.${s.key}`), theme: theme.name })" v-bind="PAPER" :dots="PAPER.width" sizes="(min-width: 64rem) 336px, 48vw" class="size-full object-cover" />
        </button>
      </div>
    </div>

    <!-- As many covers in a row as there is room for: a new theme needs a place in PAPER_THEMES and nothing here. -->
    <fieldset class="mt-14 sm:mt-20">
      <legend class="text-sm font-semibold text-ink">{{ t("choose") }}</legend>
      <div class="mt-3 grid grid-cols-4 gap-x-4 gap-y-5 sm:grid-cols-[repeat(auto-fit,minmax(4rem,1fr))] sm:gap-x-4">
        <label v-for="p in PAPER_THEMES" :key="p.key" class="group relative cursor-pointer">
          <input v-model="chosen" type="radio" name="paper" :value="p.key" class="site-over" />
          <SizedImage :src="picture(p.key, 'cover')" alt="" v-bind="PAPER" :dots="PAPER.width" :most="240" sizes="80px" class="h-auto w-full max-w-20 rounded-[3px] bg-white ring-1 ring-black/10 ring-offset-2 ring-offset-bg transition-shadow group-hover:ring-line-strong group-has-checked:ring-2 group-has-checked:ring-accent group-has-focus-visible:outline-2 group-has-focus-visible:outline-offset-4 group-has-focus-visible:outline-accent" />
          <span class="mt-2.5 block text-sm font-medium text-ink-2 group-hover:text-ink group-has-checked:font-semibold group-has-checked:text-accent forced-colors:group-has-checked:underline">{{ p.name }}</span>
        </label>
      </div>
      <p class="mt-5 min-h-12 max-w-[72ch] text-body text-ink-2 max-sm:min-h-24" aria-live="polite">{{ t(`says.${theme.key}`) }}</p>
    </fieldset>
  </div>
</template>
