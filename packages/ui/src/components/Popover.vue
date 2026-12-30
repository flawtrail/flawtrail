<script setup lang="ts">
import { useId } from "vue";
import { Popover } from "@ark-ui/vue/popover";

withDefaults(
  defineProps<{
    placement?: "bottom-start" | "bottom-end" | "bottom" | "top" | "top-start" | "top-end" | "right-start" | "left-start" | "right" | "left";
    contentClass?: string;
    gutter?: number;
    modal?: boolean;
    autoFocus?: boolean;
    /** Where somebody goes on when it opens, if that isn't the first thing in it. */
    focusOn?: () => HTMLElement | null;
  }>(),
  { placement: "bottom-start", contentClass: "w-72 p-3", gutter: 6, autoFocus: true },
);
const open = defineModel<boolean>("open", { default: false });
// What opens it also names it, for a screen reader.
const trigger = useId();
</script>

<template>
  <Popover.Root v-model:open="open" :ids="{ trigger }" :positioning="{ placement, gutter }" :modal="modal" :auto-focus="autoFocus" :initial-focus-el="focusOn" lazy-mount unmount-on-exit>
    <Popover.Trigger v-if="$slots.default" as-child>
      <slot />
    </Popover.Trigger>
    <Popover.Anchor v-if="$slots.anchor" as-child>
      <slot name="anchor" />
    </Popover.Anchor>
    <Teleport to="body">
      <Popover.Positioner>
        <Popover.Content :aria-labelledby="$slots.default ? trigger : undefined" :class="['sk-float sk-pop z-[70] max-w-[calc(100vw-1rem)] outline-none', contentClass]">
          <slot name="content" :close="() => (open = false)" />
        </Popover.Content>
      </Popover.Positioner>
    </Teleport>
  </Popover.Root>
</template>
