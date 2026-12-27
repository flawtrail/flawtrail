<script setup lang="ts">
/** Around text from a guide: the buttons beside its code have no script of their own (content/ProsePre.vue). */
const { as = "div" } = defineProps<{ as?: string }>();

const said = ref("");
async function copy(e: MouseEvent) {
  const code = (e.target as Element).closest("[data-copy]")?.previousElementSibling?.textContent;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code.trimEnd());
  } catch {
    return; // Not allowed. The text can be selected.
  }
  said.value = "Copied";
  setTimeout(() => (said.value = ""), 1800);
}
</script>

<template>
  <component :is="as" @click="copy">
    <slot />
    <p role="status" :class="['fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-bg transition-opacity', !said && 'pointer-events-none opacity-0']">{{ said }}</p>
  </component>
</template>
