<script setup lang="ts">
import icon from "../../../plugins/jira/icon.svg?url";

// The agent uses a tool that a plugin gave it. The name of the tool, what is sent along and
// the answer are what went over the line when the next shot was filmed (record/story.ts).
const props = defineProps<{ beat: number }>();

/** It lands a little too large, and is still at once. */
const lands = (at: number, by = 0.12) => ({ transform: `scale(${1 + by * Math.max(0, 1 - (props.beat - at) * 4) ** 3})` });
</script>

<template>
  <div class="absolute inset-0 bg-[#2c2d5a] px-[96px] pt-[70px] text-white">
    <p class="flex items-center gap-[24px] text-[56px] leading-none font-semibold tracking-[-0.02em] text-[#c9c3ff]"><img :src="icon" class="size-[76px]" />An AI agent, with the plugin for Jira</p>
    <div class="mt-[52px] origin-left font-mono font-semibold tracking-[-0.04em]" :style="lands(0)">
      <p class="text-[156px] leading-none">jira_create_ticket</p>
      <p class="mt-[36px] text-[60px] leading-none text-[#a5a7cc]">finding: cmy6z7xa9000fe8ulvgnivx1s</p>
    </div>
    <div v-if="beat >= 1.25" class="absolute right-0 bottom-0 left-0 origin-left px-[96px] pb-[230px]" :style="lands(1.25)">
      <p class="film-big text-[124px] text-[#f3b341]">Nothing has been done yet.</p>
      <p class="mt-[14px] text-[66px] leading-tight font-semibold tracking-[-0.025em]">A person reads it, may change it, and decides.</p>
    </div>
  </div>
</template>
