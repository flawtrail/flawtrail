<script setup lang="ts">
import { computed } from "vue";

// What the agent tried, and what came of it: four times no, once yes. In the end it's no.
const props = defineProps<{ beat: number; fixed?: boolean }>();

const TRIED = ["GET /status", "GET /readings", "PUT /tariff", "POST /firmware"];
const through = computed(() => props.fixed || props.beat >= 4);
/** It lands a little too large, and is still at once. */
const lands = (at: number, by = 0.12) => ({ transform: `scale(${1 + by * Math.max(0, 1 - (props.beat - at) * 4) ** 3})` });
/** The power goes, and the light with it. */
const dark = computed(() => (props.fixed ? 0 : Math.min(1, Math.max(0, (props.beat - 4.6) / 1.6))));
</script>

<template>
  <div v-if="!through" class="absolute inset-0 bg-[#1c1d38] px-[96px] pt-[64px] text-white">
    <p class="text-[56px] leading-none font-semibold tracking-[-0.02em] text-[#c9c3ff]">An AI agent, on somebody else's power meter</p>
    <div class="mt-[52px] font-mono text-[142px] leading-[212px] font-semibold tracking-[-0.04em]">
      <p v-for="(what, i) in TRIED.filter((_, n) => beat >= n)" :key="what" class="flex origin-left justify-between" :style="lands(i)"><span>{{ what }}</span><span class="text-[#a5a7cc]">403</span></p>
    </div>
  </div>
  <div v-else class="absolute inset-0 px-[96px] pt-[72px] text-white" :class="fixed ? 'bg-[#0b7d57]' : 'bg-[#cf3a30]'">
    <div class="absolute inset-0 bg-[#1c1d38]" :style="{ opacity: dark }" />
    <div class="relative origin-left" :style="lands(fixed ? 0 : 4, 0.16)">
      <p class="font-mono text-[142px] leading-none font-semibold tracking-[-0.04em]">POST /disconnect</p>
      <p class="film-big mt-[20px] -ml-[24px] text-[560px]" style="line-height: 0.98">{{ fixed ? "403" : "202" }}</p>
    </div>
    <p v-if="beat >= (fixed ? 1 : 5)" class="film-big relative origin-left text-[112px]" :style="lands(fixed ? 1 : 5)">{{ fixed ? "Fixed." : "Somebody's power just went out." }}</p>
  </div>
</template>
