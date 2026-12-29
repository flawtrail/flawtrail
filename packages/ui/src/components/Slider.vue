<script setup lang="ts">
import { computed } from "vue";
import { Slider } from "@ark-ui/vue/slider";

const props = withDefaults(defineProps<{ label?: string; /** Its name for screen readers, when there is no label to see. */ ariaLabel?: string; min?: number; max?: number; step?: number; format?: (v: number) => string }>(), {
  min: 0,
  max: 1,
  step: 0.01,
});
const model = defineModel<number>({ default: 0 });
const arr = computed({ get: () => [model.value], set: (v: number[]) => (model.value = v[0] ?? props.min) });
const display = computed(() => (props.format ? props.format(model.value) : String(model.value)));
</script>

<template>
  <Slider.Root v-model="arr" :min="min" :max="max" :step="step" :aria-label="label || !ariaLabel ? undefined : [ariaLabel]" :get-aria-value-text="() => display" class="flex flex-col gap-1.5">
    <div v-if="label" class="flex items-center justify-between">
      <Slider.Label class="sk-label">{{ label }}</Slider.Label>
      <span class="text-xs text-muted tabular-nums">{{ display }}</span>
    </div>
    <Slider.Control class="relative flex h-5 items-center">
      <Slider.Track class="h-1 flex-1 rounded-full bg-line">
        <Slider.Range class="h-full rounded-full bg-accent" />
      </Slider.Track>
      <Slider.Thumb :index="0" v-bind="label ? {} : { 'aria-labelledby': undefined }" class="size-3.5 rounded-full border border-edge bg-white after:absolute after:-inset-1.5 shadow-[0_1px_3px_rgb(0_0_0/0.2)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--sk-focus)]">
        <Slider.HiddenInput />
      </Slider.Thumb>
    </Slider.Control>
  </Slider.Root>
</template>
