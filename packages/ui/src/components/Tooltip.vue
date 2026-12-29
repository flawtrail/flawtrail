<script setup lang="ts">
import { Tooltip } from "@ark-ui/vue/tooltip";
import Kbd from "./Kbd.vue";

withDefaults(
  defineProps<{
    content?: string;
    shortcut?: string;
    placement?: "top" | "bottom" | "left" | "right" | "top-start" | "bottom-start" | "bottom-end" | "top-end";
    disabled?: boolean;
    openDelay?: number;
  }>(),
  { placement: "bottom", openDelay: 450 },
);
</script>

<template>
  <!-- It stays while it is pointed at, so that a long one can be read enlarged. -->
  <slot v-if="disabled || (!content && !shortcut && !$slots.content)" />
  <Tooltip.Root v-else :open-delay="openDelay" :close-delay="60" :positioning="{ placement, gutter: 6 }" interactive lazy-mount unmount-on-exit>
    <Tooltip.Trigger as-child>
      <slot />
    </Tooltip.Trigger>
    <Teleport to="body">
      <Tooltip.Positioner>
        <Tooltip.Content
          class="sk-pop z-[80] flex max-w-72 items-center gap-2 rounded-md bg-[#172026] px-2 py-1 text-xs text-white shadow-float dark:bg-[#2a353b]"
        >
          <slot name="content">{{ content }}</slot>
          <Kbd v-if="shortcut" :shortcut="shortcut" class="[&_kbd]:border-white/15 [&_kbd]:bg-white/10 [&_kbd]:text-white/80" />
        </Tooltip.Content>
      </Tooltip.Positioner>
    </Teleport>
  </Tooltip.Root>
</template>
