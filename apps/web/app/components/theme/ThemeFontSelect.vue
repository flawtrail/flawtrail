<script setup lang="ts">
import { BUILTIN_FONTS, fontStack, type CustomFont } from "@flawtrail/core";

// Family picker: self-hosted built-ins plus the theme's uploaded families.
const props = defineProps<{ label: string; custom: CustomFont[]; filter?: "mono" }>();
const model = defineModel<string>({ required: true });
const options = computed(() => {
  const builtin = BUILTIN_FONTS.filter((f) => (props.filter === "mono" ? f.category === "mono" : f.category !== "mono")).map((f) => ({ label: f.family, value: f.family, description: f.note, font: fontStack(f.family, f.category) }));
  const custom = [...new Set(props.custom.map((f) => f.family))].map((fam) => ({ label: fam, value: fam, description: "Uploaded" }));
  const all = [...custom, ...builtin];
  if (model.value && !all.some((o) => o.value === model.value)) all.unshift({ label: model.value, value: model.value, description: "Not available" });
  return all;
});
</script>

<template>
  <Select v-model="model" :label="label" :options="options" size="sm" />
</template>
