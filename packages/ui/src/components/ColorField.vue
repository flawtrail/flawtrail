<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { readColor } from "@flawtrail/core";
import { $t } from "@flawtrail/i18n/say";
import { pastedColor, rememberColor } from "../colors";
import ColorPicker from "./ColorPicker.vue";
import type { ColorGroup, ColorPair } from "../types";
import { aboutField, uid } from "../utils";

/** `ariaLabel` is its name where no label is shown. What `swatches`, `against` and `alpha` do is in ColorPicker. */
const props = withDefaults(defineProps<{ label?: string; swatches?: ColorGroup[]; against?: ColorPair; alpha?: boolean; help?: string; compact?: boolean; ariaLabel?: string }>(), { swatches: () => [] });
const model = defineModel<string>({ default: "#000000" });
const id = uid("color-field");
const name = computed(() => props.label ?? props.ariaLabel ?? $t("ui.color.color"));

const text = ref(model.value);
watch(model, (v) => (text.value = v));
function commit() {
  const now = readColor(model.value);
  const color = readColor(text.value);
  const next = color && (props.alpha || (now && now.length > 7) ? color : color.slice(0, 7));
  if (next && next !== now) {
    model.value = next;
    rememberColor(next);
  }
  text.value = model.value;
}
/** A whole colour is there at once. Half of one waits for the rest. */
function paste(e: ClipboardEvent) {
  const color = pastedColor(e);
  if (!color) return;
  e.preventDefault();
  text.value = color;
  commit();
}
</script>

<template>
  <div :class="compact ? 'flex items-center gap-2' : 'flex flex-col gap-1.5'">
    <label v-if="label" :for="id" class="sk-label">{{ label }}</label>
    <div class="sk-input flex items-center gap-2 !pl-1">
      <ColorPicker v-model="model" :label="name" :swatches="swatches" :against="against" :alpha="alpha">
        <button type="button" :class="['relative size-6.5 shrink-0 rounded-sm ring-1 ring-ink/15 ring-inset pointer-coarse:before:absolute pointer-coarse:before:-inset-2.5', !readColor(model) && 'sk-no-color']" :style="{ background: readColor(model) ?? undefined }" />
      </ColorPicker>
      <input
        :id="id"
        v-model="text"
        class="h-full min-w-0 flex-1 bg-transparent font-mono text-xs outline-none"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
        :aria-label="$t('ui.color.codeOf', { what: name })"
        :aria-describedby="aboutField(id, help)"
        @blur="commit"
        @paste="paste"
        @keydown.enter.prevent="commit"
      />
    </div>
    <p v-if="help" :id="`${id}-about`" class="sk-help">{{ help }}</p>
  </div>
</template>
