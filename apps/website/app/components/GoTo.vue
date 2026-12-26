<script setup lang="ts">
import type { ButtonSize, ButtonVariant } from "@flawtrail/ui";
import { buttonClass } from "@flawtrail/ui/button";

// A link that looks like the kit's Button. Button itself brings every icon of the
// app along, and this is on pages that should be light.
withDefaults(defineProps<{ to: string; variant?: ButtonVariant; size?: ButtonSize }>(), { variant: "secondary", size: "md" });
</script>

<template>
  <NuxtLink :to="to" :class="buttonClass({ variant, size })"><slot /></NuxtLink>
</template>
