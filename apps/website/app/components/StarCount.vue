<script setup lang="ts">
import { Star } from "@lucide/vue";

const say = useSay();
</script>

<template>
  <span class="flex items-center gap-1 tabular-nums text-ink-2"><Star :size="13" class="fill-current text-[#c98a00] dark:text-[#f2c14b]" aria-hidden="true" />{{ shortNumber(STARS.stars, say(".", ",")) }}</span>
</template>
