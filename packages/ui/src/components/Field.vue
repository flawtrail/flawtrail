<script setup lang="ts">
import { computed, provide } from "vue";
import { aboutField, FIELD_LABEL, uid } from "../utils";

// The input inside names the text below it with aria-describedby, see aboutField. Without
// `for` the label is for all that is in here together.
const props = defineProps<{ label?: string; help?: string; error?: string | null; for?: string; inline?: boolean }>();
const own = uid("field");
const about = computed(() => props.error || (props.inline ? undefined : props.help));
const group = computed(() => (props.for || !props.label ? undefined : `${own}-label`));
provide(FIELD_LABEL, group);
</script>

<template>
  <div :role="group && 'group'" :aria-labelledby="group" :aria-describedby="group && aboutField(own, about)" :class="inline ? 'flex items-center justify-between gap-4' : 'flex flex-col gap-1.5'">
    <span v-if="group" :id="group" class="sk-label">{{ label }}</span>
    <label v-else-if="label" :for="$props.for" class="sk-label">{{ label }}</label>
    <slot />
    <p v-if="error" :id="aboutField($props.for ?? own, about)" class="sk-error" role="alert">{{ error }}</p>
    <p v-else-if="help && !inline" :id="aboutField($props.for ?? own, about)" class="sk-help">{{ help }}</p>
  </div>
</template>
