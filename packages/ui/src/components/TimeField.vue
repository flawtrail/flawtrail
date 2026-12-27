<script setup lang="ts">
import { ref, watch } from "vue";
import { readClock } from "@flawtrail/core";
import { $t } from "@flawtrail/i18n/say";
import TextField from "./TextField.vue";

// A time of day, always on a clock with 24 hours. People can write it the way they
// say it (1405, 9.30, 2:05 pm); it becomes 14:05 when they leave the field. Arrow up
// and down change it by a minute, with Shift by an hour.
defineProps<{ label?: string; ariaLabel?: string; help?: string; error?: string | null; disabled?: boolean; autofocus?: boolean; required?: boolean }>();
/** "14:05", nothing, or what was written when that isn't a time. */
const model = defineModel<string>({ default: "" });
const text = ref(model.value);
const wrong = ref(false);
watch(model, (v) => {
  if (v === text.value) return;
  text.value = v;
  wrong.value = false;
});

function set(v: string) {
  text.value = v;
  model.value = v;
}
function write(v: string) {
  text.value = v;
  wrong.value = false;
  // Half a time says nothing yet.
  if (!v || /^\d{2}:\d{2}$/.test(v)) model.value = v;
}
function done() {
  const written = text.value.trim();
  const clock = readClock(written);
  wrong.value = !!written && !clock;
  set(clock ?? written);
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Enter") return done();
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  e.preventDefault();
  const from = readClock(text.value);
  const now = new Date();
  const minutes = from ? Number(from.slice(0, 2)) * 60 + Number(from.slice(3)) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 60 : 1) : now.getHours() * 60 + now.getMinutes();
  const day = (minutes + 1440) % 1440;
  wrong.value = false;
  set(`${String(Math.floor(day / 60)).padStart(2, "0")}:${String(day % 60).padStart(2, "0")}`);
}
</script>

<template>
  <TextField :model-value="text" :label="label" :aria-label="ariaLabel" :help="help" :error="error || (wrong ? $t('ui.time.wrongFormat') : null)" :disabled="disabled" :autofocus="autofocus" :required="required" :maxlength="10" :placeholder="$t('ui.time.placeholder')" autocomplete="off" input-class="tabular-nums" @update:model-value="write(String($event ?? ''))" @blur="done" @keydown="onKey">
    <template #suffix><slot name="suffix" /></template>
  </TextField>
</template>
