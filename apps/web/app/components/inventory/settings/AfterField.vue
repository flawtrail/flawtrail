<script setup lang="ts">
import { Field, NumberField, Segmented } from "@flawtrail/ui";

// Something that happens after so many days or months, or never. 0 is never.
const props = defineProps<{ label: string; help?: string; never: string; after: string; span: "days" | "months"; /** What it becomes when somebody turns it on. */ usual: number; max: number }>();
const model = defineModel<number>({ required: true });
/** What stood there before somebody chose never. */
const last = ref(model.value || props.usual);
watch(model, (n) => n && (last.value = n));
const on = computed({ get: () => (model.value ? "after" : "never"), set: (v: "after" | "never") => (model.value = v === "after" ? last.value : 0) });
const options = computed(() => [{ label: props.never, value: "never" as const }, { label: props.after, value: "after" as const }]);
</script>

<template>
  <Field :label="label" :help="help">
    <div class="flex flex-wrap items-center gap-2">
      <Segmented v-model="on" :options="options" />
      <NumberField v-if="model" v-model="model" :min="1" :max="max" :precision="0" :unit="$t(`inventory.settings.${span}`)" :aria-label="`${label}, ${$t(`inventory.settings.${span}`)}`" class="w-36" />
    </div>
  </Field>
</template>
