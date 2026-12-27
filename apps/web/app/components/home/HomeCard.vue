<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// The frame of most widgets: a title, one line about it, and where the rest is.
defineProps<{ title: string; about?: string; to?: string; link?: string }>();
const id = useId();
</script>

<template>
  <section class="sk-card overflow-hidden" :aria-labelledby="id">
    <div class="p-5">
      <div class="flex items-center justify-between gap-4">
        <h2 :id="id" class="sk-card-title">{{ title }}</h2>
        <NuxtLink v-if="to" :to="to" class="sk-action">{{ link ?? $t("app.common.viewAll") }} <Icon name="arrow-right" :size="14" /></NuxtLink>
      </div>
      <p v-if="about" class="mt-1 text-sm text-muted">{{ about }}</p>
    </div>
    <slot />
  </section>
</template>
