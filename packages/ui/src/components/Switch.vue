<script setup lang="ts">
import { Switch } from "@ark-ui/vue/switch";
import { aboutField, uid } from "../utils";

withDefaults(defineProps<{ label?: string; /** Its name for screen readers, when there is no label to see. */ ariaLabel?: string; help?: string; disabled?: boolean; size?: "sm" | "md" }>(), { size: "sm" });
const model = defineModel<boolean>({ default: false });
const id = uid("sw");
</script>

<template>
  <!-- The help stays as it is when it can't be changed: it says why. -->
  <Switch.Root v-model:checked="model" :disabled="disabled" class="group relative flex items-center justify-between gap-3">
    <span v-if="label || help" class="min-w-0">
      <Switch.Label class="block text-sm text-ink data-[disabled]:opacity-50">{{ label }}</Switch.Label>
      <span v-if="help" :id="aboutField(id, help)" class="block text-xs text-muted">{{ help }}</span>
    </span>
    <!-- All of it in spacing units, so the knob keeps its distance to both ends with compact spacing and larger text. -->
    <Switch.Control
      :class="[
        'relative inline-flex shrink-0 items-center rounded-full bg-edge transition-colors duration-150 data-[state=checked]:bg-accent data-[disabled]:opacity-50',
        size === 'md' ? 'h-5 w-9' : 'h-4.5 w-8',
      ]"
    >
      <Switch.Thumb
        :class="[
          'block rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.25)] data-[state=checked]:bg-accent-ink transition-transform duration-150 ease-[var(--ease-out-quint)]',
          size === 'md' ? 'size-4 translate-x-0.5 data-[state=checked]:translate-x-4.5' : 'size-3.5 translate-x-0.5 data-[state=checked]:translate-x-4',
        ]"
      />
    </Switch.Control>
    <Switch.HiddenInput :aria-label="label ? undefined : ariaLabel" :aria-describedby="aboutField(id, help)" />
  </Switch.Root>
</template>
