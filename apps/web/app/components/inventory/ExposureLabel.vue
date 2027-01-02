<script setup lang="ts">
import type { Exposure } from "@flawtrail/core/inventory";
import { Icon } from "@flawtrail/ui";

defineProps<{ exposure: Exposure; /** Without a heading that says what it is about. */ alone?: boolean }>();
</script>

<template>
  <span :class="['inline-flex items-center gap-1.5 align-bottom whitespace-nowrap', EXPOSURE_LOOK[exposure].text]"><Icon :name="EXPOSURE_LOOK[exposure].icon" :size="15" />{{ alone && exposure === "unknown" ? $t("inventory.asset.exposureUnknown") : exposureLabel(exposure) }}</span>
</template>
