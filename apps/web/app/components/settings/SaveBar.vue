<script setup lang="ts">
import { clearSaveBar } from "@flawtrail/ui";

// Saves everything on a page of settings. It stays in sight at the bottom, as wide as the cards.
// What else there is to do goes in the slot, on the left.
defineProps<{ dirty: boolean; saving?: boolean; disabled?: boolean }>();
onMounted(clearSaveBar);
</script>

<template>
  <div data-save-bar class="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-line bg-bg/95 py-4 backdrop-blur">
    <div v-if="$slots.default" class="mr-auto flex flex-wrap items-center gap-x-3 gap-y-2"><slot /></div>
    <span v-if="dirty" class="text-xs text-muted">{{ $t("app.common.unsaved") }}</span>
    <Button type="submit" variant="primary" :disabled="!dirty || disabled" :loading="saving">{{ $t("app.common.saveChanges") }}</Button>
  </div>
</template>
