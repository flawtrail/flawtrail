<script setup lang="ts">
// The icon a component has in the lists it is chosen from.
const icon = defineModel<string>({ required: true });
defineProps<{ disabled?: boolean }>();

const ICONS = ["puzzle", "hash", "gauge", "chart-column", "chart-line", "chart-pie", "table", "list", "users", "user-round", "shield-alert", "target", "flag", "calendar", "clock", "quote", "badge-check", "circle-check", "star", "tag", "briefcase", "building-2", "leaf", "zap", "scale", "trending-up", "map-pin", "mail", "link", "file-text", "layers", "milestone", "activity", "percent", "award"];
</script>

<template>
  <Field :label="$t('library.components.icon')">
    <div class="grid grid-cols-6 gap-1 sm:grid-cols-9">
      <button
        v-for="i in ICONS"
        :key="i"
        type="button"
        :aria-label="i"
        :aria-pressed="icon === i"
        :disabled="disabled"
        :class="['grid size-8 place-items-center rounded-sm transition-colors', icon === i ? 'bg-active text-ink' : 'text-muted enabled:hover:bg-hover']"
        @click="icon = i"
      >
        <Icon :name="i" :size="15" />
      </button>
    </div>
  </Field>
</template>
