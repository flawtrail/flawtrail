<script setup lang="ts">
// A value that leads to the other assets with the same one. `to` is null where a list can't be narrowed by it.
defineProps<{ to: string | null; /** What it is: ASN, Country. */ what: string }>();
</script>

<template>
  <NuxtLink v-if="to" :to="to" class="text-ink underline decoration-line-strong underline-offset-3 hover:decoration-current" :title="$t('inventory.asset.same', { what })"><slot /></NuxtLink>
  <span v-else><slot /></span>
</template>
