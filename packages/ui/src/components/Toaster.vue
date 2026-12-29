<script setup lang="ts">
import { Toast, Toaster } from "@ark-ui/vue/toast";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "@lucide/vue";
import { $t } from "@flawtrail/i18n/say";
import Spinner from "./Spinner.vue";
import { toaster } from "../toast";
</script>

<template>
  <!-- Out of the page, because a dialog hides everything in the page from screen readers. -->
  <Teleport to="body">
    <Toaster v-slot="t" :toaster="toaster">
      <Toast.Root class="sk-toast sk-float flex w-[min(92vw,360px)] items-start gap-2.5 py-2.5 pr-2 pl-3">
        <span class="mt-0.5 shrink-0">
          <CircleCheck v-if="t.type === 'success'" :size="16" class="text-success" />
          <CircleAlert v-else-if="t.type === 'error'" :size="16" class="text-danger" />
          <TriangleAlert v-else-if="t.type === 'warning'" :size="16" class="text-warning" />
          <Spinner v-else-if="t.type === 'loading'" :size="15" class="text-muted" />
          <Info v-else :size="16" class="text-info" />
        </span>
        <div class="min-w-0 flex-1">
          <Toast.Title class="text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ t.title }}</Toast.Title>
          <Toast.Description v-if="t.description" class="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">{{ t.description }}</Toast.Description>
        </div>
        <Toast.ActionTrigger v-if="t.action" class="h-6 shrink-0 rounded-md px-2 text-xs font-medium text-accent hover:bg-accent-soft">{{ t.action.label }}</Toast.ActionTrigger>
        <Toast.CloseTrigger class="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:bg-hover hover:text-ink" :aria-label="$t('ui.close')"><X :size="14" /></Toast.CloseTrigger>
      </Toast.Root>
    </Toaster>
  </Teleport>
</template>

<style>
.sk-toast {
  translate: var(--x) var(--y);
  scale: var(--scale);
  z-index: var(--z-index);
  height: var(--height);
  opacity: var(--opacity);
  will-change: translate, opacity, scale;
  transition: translate 400ms, scale 400ms, opacity 400ms, height 400ms;
  transition-timing-function: cubic-bezier(0.21, 1.02, 0.73, 1);
}
/* One behind another can be the taller one, so nothing of it may be read until they are apart. */
.sk-toast > :not([data-ghost]) {
  transition: opacity 200ms;
}
.sk-toast[data-overlap][data-sibling] > :not([data-ghost]) {
  opacity: 0;
}
.sk-toast[data-state="closed"] {
  transition: translate 400ms, scale 400ms, opacity 200ms;
  transition-timing-function: cubic-bezier(0.06, 0.71, 0.55, 1);
}
</style>
