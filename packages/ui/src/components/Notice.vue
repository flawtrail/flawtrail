<script setup lang="ts">
import type { Component } from "vue";
import Icon from "./Icon.vue";

// Something to know before going on, in a soft amber or red box. `md` for the
// top of a page, `sm` between other things. What went wrong with a form is an
// ErrorText.
withDefaults(defineProps<{ tone?: "warning" | "danger"; icon?: string | Component; size?: "sm" | "md" }>(), { tone: "warning", icon: "triangle-alert", size: "sm" });
</script>

<template>
  <div :class="['sk-notice', size === 'md' && 'sk-notice-md', tone === 'danger' && 'sk-notice-danger']">
    <Icon :name="icon" :size="size === 'md' ? 16 : 15" />
    <div><slot /></div>
  </div>
</template>
