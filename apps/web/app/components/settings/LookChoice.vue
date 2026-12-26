<script setup lang="ts" generic="T extends string">
// One of a few looks, each with a small picture of itself in the default slot.
defineProps<{ label: string; options: { label: string; value: T }[]; help?: string }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <Field :label="label" :help="help">
    <div class="flex flex-wrap gap-2" role="group" :aria-label="label">
      <button
        v-for="o in options"
        :key="o.value"
        type="button"
        :aria-pressed="model === o.value"
        :class="['flex h-9 items-center gap-2 rounded-md border pr-3 pl-2 text-sm', model === o.value ? 'border-ink font-medium text-ink' : 'border-line text-ink-2 hover:border-line-strong']"
        @click="model = o.value"
      >
        <slot :value="o.value" />{{ o.label }}
      </button>
    </div>
  </Field>
</template>
