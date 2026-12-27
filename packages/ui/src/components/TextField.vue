<script setup lang="ts">
import { ref, type Component } from "vue";
import Icon from "./Icon.vue";
import Field from "./Field.vue";
import { aboutField, uid } from "../utils";

const props = withDefaults(
  defineProps<{
    label?: string;
    /** Its name for screen readers, when there is no label to see. */
    ariaLabel?: string;
    help?: string;
    error?: string | null;
    placeholder?: string;
    type?: string;
    icon?: string | Component;
    suffix?: string;
    disabled?: boolean;
    autofocus?: boolean;
    autocomplete?: string;
    /** Which keyboard a phone shows. */
    inputmode?: "text" | "numeric" | "decimal" | "email" | "url";
    size?: "sm" | "md";
    name?: string;
    required?: boolean;
    maxlength?: number;
    inputClass?: string;
    /** What is offered while somebody types. Anything else is fine too. */
    suggestions?: string[];
  }>(),
  { type: "text", size: "sm" },
);
const model = defineModel<string | number | null>({ default: "" });
const emit = defineEmits<{ enter: [] ; blur: [] }>();
const id = uid("tf");
const input = ref<HTMLInputElement | null>(null);
defineExpose({ focus: () => input.value?.focus(), select: () => input.value?.select() });
</script>

<template>
  <Field :label="label" :help="help" :error="error" :for="id">
    <div :class="['sk-input flex items-center gap-2', size === 'md' ? 'h-9' : '', disabled ? 'opacity-55' : '']" :aria-invalid="error ? 'true' : undefined">
      <Icon v-if="icon" :name="icon" :size="15" class="-ml-0.5 text-faint" />
      <input
        :id="id"
        ref="input"
        v-model="model"
        :name="name"
        :type="type"
        :placeholder="placeholder"
        :disabled="disabled"
        :autofocus="autofocus"
        :autocomplete="autocomplete"
        :inputmode="inputmode"
        :required="required"
        :maxlength="maxlength"
        :list="suggestions?.length ? `${id}-list` : undefined"
        :aria-label="ariaLabel"
        :aria-describedby="aboutField(id, error || help)"
        :aria-invalid="error ? 'true' : undefined"
        :class="['h-full min-w-0 flex-1 bg-transparent outline-none', inputClass]"
        @keydown.enter="emit('enter')"
        @blur="emit('blur')"
      />
      <datalist v-if="suggestions?.length" :id="`${id}-list`"><option v-for="s in suggestions" :key="s" :value="s" /></datalist>
      <span v-if="suffix" class="text-xs text-faint">{{ suffix }}</span>
      <slot name="suffix" />
    </div>
  </Field>
</template>
