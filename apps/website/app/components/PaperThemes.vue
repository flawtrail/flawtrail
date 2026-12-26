<script setup lang="ts">
// The same report under every theme: real pages, drawn by scripts/pictures.ts.
const { first = "perimeter" } = defineProps<{ /** The one it begins with. */ first?: (typeof PAPER_THEMES)[number]["key"] }>();
const say = useSay();
const chosen = ref<string>(first);
const theme = computed(() => PAPER_THEMES.find((t) => t.key === chosen.value)!);
</script>

<template>
  <div class="grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14">
    <div>
      <slot />
      <fieldset class="mt-6">
        <legend class="mb-2 text-sm font-semibold text-ink">{{ say("See it in another theme", "Se den i et annet tema") }}</legend>
        <div class="flex flex-wrap gap-2">
          <label v-for="t in PAPER_THEMES" :key="t.key" class="cursor-pointer rounded-lg border border-line bg-panel px-3 py-1.5 text-sm font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent has-focus-visible:ring-2 has-focus-visible:ring-accent">
            <input v-model="chosen" type="radio" name="paper" :value="t.key" class="sr-only" />{{ t.name }}
          </label>
        </div>
        <p class="mt-3 min-h-10 max-w-[48ch] text-sm text-muted" aria-live="polite">{{ say(theme.says, theme.norwegian) }}</p>
      </fieldset>
    </div>
    <div class="grid grid-cols-2 gap-3 sm:gap-6">
      <button v-for="(s, i) in SHEETS" :key="s.key" type="button" data-enlarge :aria-label="say(`Show it large: ${s.name}, ${theme.name}`, `Vis den stor: ${s.norwegian}, ${theme.name}`)" :class="['block cursor-zoom-in aspect-[210/297] overflow-hidden rounded-sm bg-white shadow-[0_2px_4px_rgb(21_27_60/0.08),0_30px_60px_-30px_rgb(21_27_60/0.45)] ring-1 ring-black/10', i === 1 && 'translate-y-4 sm:translate-y-8']">
        <img :src="`/pictures/paper-${theme.key}-${s.key}.webp`" :alt="say(`${s.name} of the sample report, in the theme ${theme.name}`, `${s.norwegian} i eksempelrapporten, i temaet ${theme.name}`)" width="720" height="1018" loading="lazy" decoding="async" class="size-full object-cover" />
      </button>
    </div>
  </div>
</template>
