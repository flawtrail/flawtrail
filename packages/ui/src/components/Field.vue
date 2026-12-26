<script setup lang="ts">
// The input inside names the text below it with aria-describedby, see aboutField.
defineProps<{ label?: string; help?: string; error?: string | null; for?: string; inline?: boolean }>();
</script>

<template>
  <div :class="inline ? 'flex items-center justify-between gap-4' : 'flex flex-col gap-1.5'">
    <label v-if="label" :for="$props.for" class="sk-label">{{ label }}</label>
    <slot />
    <p v-if="error" :id="$props.for && `${$props.for}-about`" class="text-xs text-danger">{{ error }}</p>
    <p v-else-if="help && !inline" :id="$props.for && `${$props.for}-about`" class="sk-help">{{ help }}</p>
  </div>
</template>
