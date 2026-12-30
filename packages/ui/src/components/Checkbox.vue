<script setup lang="ts">
import { Checkbox } from "@ark-ui/vue/checkbox";
import { Check, Minus } from "@lucide/vue";
import { aboutField, uid } from "../utils";

// The slot is for a label that is more than a line of text.
defineProps<{ label?: string; help?: string; disabled?: boolean; /** Its name for screen readers, when there is no label to see. */ ariaLabel?: string; /** Some of what it stands for is chosen, and not all of it. */ some?: boolean }>();
const model = defineModel<boolean>({ default: false });
const id = uid("cb");
</script>

<template>
  <!-- The help stays as it is when it can't be changed: it says why. -->
  <Checkbox.Root
    :checked="some && !model ? 'indeterminate' : model"
    :disabled="disabled"
    class="group relative flex items-start gap-2.5"
    @update:checked="(v) => (model = v === true)"
  >
    <Checkbox.Control
      class="mt-0.5 grid size-4 shrink-0 place-items-center rounded-xs border border-edge bg-panel transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent data-[focus-visible]:ring-2 data-[focus-visible]:ring-[var(--sk-focus)] data-[disabled]:opacity-50"
    >
      <Checkbox.Indicator><Check :size="12" :stroke-width="3" class="text-accent-ink" /></Checkbox.Indicator>
      <Checkbox.Indicator indeterminate><Minus :size="12" :stroke-width="3" class="text-accent-ink" /></Checkbox.Indicator>
    </Checkbox.Control>
    <span v-if="label || help || $slots.default" class="min-w-0 [overflow-wrap:anywhere]">
      <Checkbox.Label class="block text-sm text-ink data-[disabled]:opacity-50"><slot>{{ label }}</slot></Checkbox.Label>
      <span v-if="help" :id="aboutField(id, help)" class="block text-xs text-muted">{{ help }}</span>
    </span>
    <Checkbox.HiddenInput :aria-label="ariaLabel" :aria-describedby="aboutField(id, help)" />
  </Checkbox.Root>
</template>
