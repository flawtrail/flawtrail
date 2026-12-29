<script setup lang="ts">
import { computed } from "vue";
import { NumberInput } from "@ark-ui/vue/number-input";
import { ChevronDown, ChevronUp } from "@lucide/vue";
import { $t } from "@flawtrail/i18n/say";
import Field from "./Field.vue";
import { aboutField, uid } from "../utils";

const props = withDefaults(
  defineProps<{ label?: string; /** Its name for screen readers, when there is no label to see. */ ariaLabel?: string; help?: string; error?: string | null; min?: number; max?: number; step?: number; unit?: string; disabled?: boolean; precision?: number }>(),
  { step: 1 },
);
const model = defineModel<number | null>({ default: 0 });
const id = uid("nf");
const str = computed({
  get: () => (model.value === null || model.value === undefined ? "" : String(model.value)),
  set: (v: string) => {
    if (v === "") return;
    const n = Number(v);
    if (Number.isFinite(n)) model.value = props.precision !== undefined ? Number(n.toFixed(props.precision)) : n;
  },
});
</script>

<template>
  <Field :label="label" :help="help" :error="error" :for="id">
    <NumberInput.Root v-model="str" :ids="{ input: id }" :min="min" :max="max" :step="step" :disabled="disabled" :format-options="{ maximumFractionDigits: precision ?? 3 }" allow-mouse-wheel class="sk-input flex items-center gap-1 !px-0 pl-2.5">
      <NumberInput.Input :aria-label="ariaLabel" :aria-describedby="aboutField(id, error || help)" :aria-invalid="error ? 'true' : undefined" class="h-full min-w-0 flex-1 bg-transparent pl-2.5 tabular-nums outline-none" />
      <span v-if="unit" class="text-xs text-faint">{{ unit }}</span>
      <NumberInput.Control :role="undefined" class="flex h-full flex-col border-l border-line">
        <NumberInput.IncrementTrigger class="grid w-6 flex-1 place-items-center text-faint hover:text-ink" :aria-label="$t('ui.increase')"><ChevronUp :size="11" /></NumberInput.IncrementTrigger>
        <NumberInput.DecrementTrigger class="grid w-6 flex-1 place-items-center text-faint hover:text-ink" :aria-label="$t('ui.decrease')"><ChevronDown :size="11" /></NumberInput.DecrementTrigger>
      </NumberInput.Control>
    </NumberInput.Root>
  </Field>
</template>
