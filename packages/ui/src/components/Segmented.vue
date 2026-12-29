<script setup lang="ts" generic="T extends string">
// One of a few choices that all fit: a field like the others, in parts, with
// the chosen one filled. In a Field it has the name of the field, elsewhere it needs an aria-label.
import { inject, type Component } from "vue";
import { SegmentGroup } from "@ark-ui/vue/segment-group";
import Icon from "./Icon.vue";
import { FIELD_LABEL } from "../utils";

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
const label = inject(FIELD_LABEL, undefined);
</script>

<template>
  <SegmentGroup.Root
    :model-value="model ?? null"
    orientation="horizontal"
    :aria-labelledby="$attrs['aria-label'] ? undefined : label"
    :class="['sk-segmented', size === 'xs' && 'sk-segmented-xs', full && 'sk-segmented-full']"
    @update:model-value="(v) => v && (model = v as T)"
  >
    <SegmentGroup.Item
      v-for="o in options"
      :key="o.value"
      :value="o.value"
      :title="o.title ?? (iconOnly ? o.label : undefined)"
      class="sk-segmented-item"
    >
      <Icon v-if="o.icon" :name="o.icon" :size="size === 'xs' ? 13 : 14" />
      <SegmentGroup.ItemText :class="iconOnly && 'sr-only'">{{ o.label }}</SegmentGroup.ItemText>
      <span v-if="o.count" class="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-2xs font-semibold tabular-nums text-accent-ink">{{ o.count }}</span>
      <SegmentGroup.ItemHiddenInput />
    </SegmentGroup.Item>
  </SegmentGroup.Root>
</template>
