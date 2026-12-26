<script setup lang="ts">
// A file, the way a folder shows it.
defineProps<{ name: string }>();
</script>

<template>
  <div class="flex items-center">
    <svg viewBox="0 0 34 43" class="h-[1.3em] shrink-0" fill="none" stroke="#5a78d8" stroke-width="2"><path d="M2 5a3 3 0 0 1 3-3h17l10 10v26a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z" fill="#dfe6ff" /><path d="M22 2v10h10M9 21h16M9 27h16M9 33h10" /></svg>
    <span class="relative ml-[0.55em] font-semibold tracking-[-0.03em] whitespace-nowrap">{{ name }}<slot /></span>
  </div>
</template>
