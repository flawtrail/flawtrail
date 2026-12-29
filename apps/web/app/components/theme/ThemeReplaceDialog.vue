<script setup lang="ts">
import { BUILTIN_CATALOGUE } from "@flawtrail/core";

// Which built-in component a theme is going to draw its own way.
const props = defineProps<{ names: readonly string[] }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ choose: [name: string] }>();

const search = ref("");
watch(open, () => (search.value = ""));
const found = computed(() => {
  const q = search.value.trim().toLowerCase();
  return BUILTIN_CATALOGUE.filter((c) => props.names.includes(c.name) && (!q || [c.name, c.label, c.description].some((text) => text.toLowerCase().includes(q))));
});
</script>

<template>
  <Dialog v-model:open="open" :title="$t('themes.components.replace')" :description="$t('themes.components.replaceHow')" size="md">
    <TextField v-model="search" icon="search" size="sm" :aria-label="$t('library.components.search')" :placeholder="$t('library.components.search')" autofocus />
    <ul class="mt-3 flex flex-col gap-px">
      <li v-for="c in found" :key="c.name" class="relative flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-hover">
        <ComponentIcon :name="c.icon" quiet />
        <div class="min-w-0 flex-1">
          <button type="button" class="text-left text-sm font-semibold text-ink outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-[var(--sk-focus)]" @click="emit('choose', c.name)">{{ c.label }}</button>
          <p class="text-sm text-muted">{{ c.description }}</p>
        </div>
      </li>
    </ul>
    <p v-if="!found.length" role="status" class="py-6 text-center text-sm text-muted">{{ $t(names.length ? "library.components.none.title" : "themes.components.allReplaced") }}</p>
  </Dialog>
</template>
