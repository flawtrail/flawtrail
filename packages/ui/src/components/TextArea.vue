<script setup lang="ts">
import { onMounted, ref } from "vue";
import Field from "./Field.vue";
import { aboutField, uid } from "../utils";

const props = withDefaults(
  defineProps<{ label?: string; ariaLabel?: string; help?: string; error?: string | null; placeholder?: string; rows?: number; disabled?: boolean; mono?: boolean; autofocus?: boolean; autosize?: boolean }>(),
  { rows: 4 },
);
const model = defineModel<string>({ default: "" });
const id = uid("ta");
const el = ref<HTMLTextAreaElement | null>(null);

function fit() {
  if (!props.autosize || !el.value) return;
  el.value.style.height = "auto";
  el.value.style.height = `${el.value.scrollHeight + 2}px`;
}
onMounted(() => {
  fit();
  // A plain autofocus attribute loses to an editor that still holds focus.
  if (props.autofocus) requestAnimationFrame(() => el.value?.focus({ preventScroll: true }));
});
defineExpose({ focus: () => el.value?.focus(), select: () => el.value?.select() });
</script>

<template>
  <Field :label="label" :help="help" :error="error" :for="id">
    <textarea
      :id="id"
      ref="el"
      v-model="model"
      :rows="rows"
      :placeholder="placeholder"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :aria-describedby="aboutField(id, error || help)"
      :aria-invalid="error ? 'true' : undefined"
      :class="['sk-input h-auto py-1.5 leading-relaxed', autosize ? 'resize-none overflow-hidden' : 'resize-y', mono ? 'font-mono text-xs' : '']"
      @input="fit"
    />
  </Field>
</template>
