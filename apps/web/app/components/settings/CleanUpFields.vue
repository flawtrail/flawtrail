<script setup lang="ts">
import { CLEAN_UPS, CLEAN_UP_KEYS, CLEAN_UP_MONTHS_MAX, type CleanUp } from "@flawtrail/core";
import { Checkbox, NumberField } from "@flawtrail/ui";

// So many months after a report was delivered, and what is deleted then. For the
// organisation (settings/old-engagements) and for one customer.
const months = defineModel<number>("months", { required: true });
const what = defineModel<CleanUp[]>("what", { required: true });
const whole = computed(() => what.value.includes("engagement"));
/** With the whole engagement goes everything else. */
const covered = (k: CleanUp) => whole.value && k !== "engagement" && k !== "remind";
const toggle = (k: CleanUp, on: boolean) => (what.value = CLEAN_UP_KEYS.filter((x) => (x === k ? on : what.value.includes(x))));
</script>

<template>
  <div class="flex flex-col gap-4">
    <NumberField v-model="months" label="Months after the report was delivered" :min="1" :max="CLEAN_UP_MONTHS_MAX" unit="months" class="max-w-60" />
    <fieldset class="flex flex-col gap-3">
      <legend class="mb-2 text-xs font-medium text-ink-2">What happens then</legend>
      <Checkbox v-for="k in CLEAN_UP_KEYS" :key="k" :model-value="covered(k) || what.includes(k)" :disabled="covered(k)" :label="CLEAN_UPS[k].label" :help="CLEAN_UPS[k].help" @update:model-value="(v: boolean) => toggle(k, v)" />
    </fieldset>
  </div>
</template>
