<script setup lang="ts">
import type { CoverLayout } from "@flawtrail/core";

// A tiny drawing of a theme's cover: enough to tell themes apart at a glance.
const props = defineProps<{ primary: string; layout: CoverLayout; size?: number }>();
const w = computed(() => props.size ?? 34);
</script>

<template>
  <span class="relative block shrink-0 overflow-hidden rounded-[3px] border border-line bg-white" :style="{ width: `${w}px`, height: `${Math.round(w * 1.414)}px` }" aria-hidden="true">
    <template v-if="layout === 'band'">
      <span class="absolute inset-x-0 top-0 h-[46%]" :style="{ background: primary }" />
      <span class="absolute left-[14%] top-[30%] h-[5%] w-[60%] rounded-[1px] bg-white/90" />
    </template>
    <template v-else-if="layout === 'fullBleed'">
      <span class="absolute inset-0" :style="{ background: primary }" />
      <span class="absolute bottom-[22%] left-[14%] h-[5%] w-[64%] rounded-[1px] bg-white/90" />
    </template>
    <template v-else-if="layout === 'split'">
      <span class="absolute inset-y-0 left-0 w-[38%]" :style="{ background: primary }" />
      <span class="absolute left-[48%] top-[40%] h-[5%] w-[40%] rounded-[1px]" :style="{ background: primary }" />
    </template>
    <template v-else-if="layout === 'typographic'">
      <span class="absolute left-[14%] top-[18%] h-[12%] w-[70%] rounded-[1px]" :style="{ background: primary }" />
      <span class="absolute left-[14%] top-[34%] h-[12%] w-[44%] rounded-[1px]" :style="{ background: primary }" />
    </template>
    <template v-else>
      <span class="absolute left-[14%] top-[12%] h-[3%] w-[24%] rounded-[1px]" :style="{ background: primary }" />
      <span class="absolute left-[14%] top-[44%] h-[6%] w-[66%] rounded-[1px]" :style="{ background: primary }" />
      <span class="absolute left-[14%] top-[54%] h-[3%] w-[44%] rounded-[1px] bg-[#c9d1d4]" />
    </template>
  </span>
</template>
