<script setup lang="ts" generic="T extends string">
// One of a few choices that all fit: a field like the others, in parts, with
// the chosen one filled.
import type { Component } from "vue";
import { SegmentGroup } from "@ark-ui/vue/segment-group";
import Icon from "./Icon.vue";

withDefaults(
  defineProps<{
    options: { label: string; value: T; icon?: string | Component; title?: string; /** How many wait there. */ count?: number }[];
    size?: "xs" | "sm";
    iconOnly?: boolean;
    full?: boolean;
  }>(),
  { size: "sm" },
);
// Without a value nothing is chosen. It has to be null: with undefined the choice before stays lit.
const model = defineModel<T>();
</script>

<template>
  <SegmentGroup.Root
    :model-value="model ?? null"
    :class="['relative inline-flex max-w-full flex-wrap overflow-hidden rounded-md bg-panel after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:border after:border-line', full ? 'flex w-full' : '']"
    @update:model-value="(v) => v && (model = v as T)"
  >
    <!-- Each part has a line before and above it. At the edges, and only there, those are cut off. -->
    <SegmentGroup.Item
      v-for="o in options"
      :key="o.value"
      :value="o.value"
      :title="o.title ?? (iconOnly ? o.label : undefined)"
      :class="[
        'relative z-10 flex items-center justify-center gap-1.5 whitespace-nowrap font-medium text-muted shadow-[-1px_0_0_var(--sk-line),0_-1px_0_var(--sk-line)] transition-colors data-[state=checked]:bg-active data-[state=checked]:text-ink data-[focus-visible]:ring-2 data-[focus-visible]:ring-inset data-[focus-visible]:ring-accent hover:text-ink',
        full ? 'flex-1' : 'flex-auto',
        size === 'xs' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm max-sm:px-2',
      ]"
    >
      <Icon v-if="o.icon" :name="o.icon" :size="size === 'xs' ? 13 : 14" />
      <SegmentGroup.ItemText v-if="!iconOnly">{{ o.label }}</SegmentGroup.ItemText>
      <span v-if="o.count" class="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-2xs font-semibold tabular-nums text-accent-ink">{{ o.count }}</span>
      <SegmentGroup.ItemHiddenInput />
    </SegmentGroup.Item>
  </SegmentGroup.Root>
</template>
