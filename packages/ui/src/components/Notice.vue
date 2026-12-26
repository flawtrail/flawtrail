<script setup lang="ts">
import type { Component } from "vue";
import Icon from "./Icon.vue";

// Something to know before going on, in a soft amber or red box. `md` for the
// top of a page, `sm` between other things. What went wrong with a form is an
// ErrorText.
withDefaults(defineProps<{ tone?: "warning" | "danger"; icon?: string | Component; size?: "sm" | "md" }>(), { tone: "warning", icon: "triangle-alert", size: "sm" });
</script>

<template>
  <div :class="['flex gap-2 text-sm text-ink-2', size === 'md' ? 'rounded-lg px-4 py-3' : 'rounded-md px-3 py-2', tone === 'danger' ? 'bg-danger-soft' : 'bg-warning-soft']">
    <Icon :name="icon" :size="size === 'md' ? 16 : 15" :class="['mt-0.5', tone === 'danger' ? 'text-danger' : 'text-warning']" />
    <div class="min-w-0 flex-1"><slot /></div>
  </div>
</template>
