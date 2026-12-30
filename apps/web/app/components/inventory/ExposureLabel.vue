<script setup lang="ts">
import type { Exposure } from "@flawtrail/core/inventory";
import { Icon } from "@flawtrail/ui";

defineProps<{ exposure: Exposure }>();
</script>

<template>
  <span :class="['inline-flex items-center gap-1.5 whitespace-nowrap', EXPOSURE_LOOK[exposure].text]"><Icon :name="EXPOSURE_LOOK[exposure].icon" :size="15" />{{ exposureLabel(exposure) }}</span>
</template>
