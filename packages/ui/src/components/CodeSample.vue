<script setup lang="ts">
// Code to read or copy. It takes the focus, so the keyboard can scroll it. A
// long one gets its height from a class, such as max-h-64.
</script>

<template>
  <pre tabindex="0" class="overflow-auto rounded-sm bg-sunken px-3 py-2.5 font-mono text-xs leading-relaxed text-ink-2"><slot /></pre>
</template>
