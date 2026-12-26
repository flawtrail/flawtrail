<script setup lang="ts">
/** What a guide is about, at a glance: the logo of what it is for, or an icon of the kit. */
defineProps<{ icon: string; logo?: string; colour?: string }>();
</script>

<template>
  <span class="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-panel text-accent" aria-hidden="true">
    <BrandLogo v-if="logo" :name="logo" size="22" :class="colour ?? 'text-ink'" />
    <Icon v-else :name="icon" :size="20" />
  </span>
</template>
