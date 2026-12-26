<script setup lang="ts">
import { NuxtLink } from "#components";
import type { ButtonSize, ButtonVariant } from "@flawtrail/ui";

// A Button that navigates (a NuxtLink underneath): prefetching, active
// classes and middle-click work like any link.
defineProps<{ to: string; variant?: ButtonVariant; size?: ButtonSize; icon?: string; square?: boolean }>();
</script>

<template>
  <Button :as="NuxtLink" :to="to" :variant="variant" :size="size" :icon="icon" :square="square"><slot /></Button>
</template>
