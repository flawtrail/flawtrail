<script setup lang="ts">
import { Star } from "@lucide/vue";

const t = useTexts("frame");
const { locale } = useLanguage();
const stars = computed(() => shortNumber(STARS.stars, locale.value));
</script>

<template>
  <span class="flex items-center gap-1 tabular-nums text-ink-2"><Star :size="13" class="fill-current text-[#c98a00] dark:text-[#f2c14b]" aria-hidden="true" /><span aria-hidden="true">{{ stars }}</span><span class="sr-only">{{ t("star.count", { stars }) }}</span></span>
</template>
