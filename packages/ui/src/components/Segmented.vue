<script setup lang="ts" generic="T extends string">
import type { Component } from "vue";
import { SegmentGroup } from "@ark-ui/vue/segment-group";
import Icon from "./Icon.vue";

withDefaults(
  defineProps<{
    options: { label: string; value: T; icon?: string | Component; title?: string }[];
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
    :class="['relative inline-flex max-w-full flex-wrap items-center rounded-lg bg-sunken p-1 ring-1 ring-inset ring-line', full ? 'flex w-full' : '']"
    @update:model-value="(v) => v && (model = v as T)"
  >
    <SegmentGroup.Indicator class="top-[var(--top)] left-[var(--left)] h-[var(--height)] w-[var(--width)] rounded-md bg-raised shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_var(--sk-line)] transition-all duration-200 ease-[var(--ease-out-quint)]" />
    <SegmentGroup.Item
      v-for="o in options"
      :key="o.value"
      :value="o.value"
      :title="o.title ?? (iconOnly ? o.label : undefined)"
      :class="[
        'relative z-10 flex items-center justify-center gap-1.5 whitespace-nowrap rounded-sm font-medium text-muted transition-colors data-[state=checked]:text-accent data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent hover:text-ink',
        full ? 'flex-1' : 'flex-auto',
        size === 'xs' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-sm max-sm:px-1.5',
      ]"
    >
      <Icon v-if="o.icon" :name="o.icon" :size="size === 'xs' ? 13 : 14" />
      <SegmentGroup.ItemText v-if="!iconOnly">{{ o.label }}</SegmentGroup.ItemText>
      <SegmentGroup.ItemControl />
      <SegmentGroup.ItemHiddenInput />
    </SegmentGroup.Item>
  </SegmentGroup.Root>
</template>
